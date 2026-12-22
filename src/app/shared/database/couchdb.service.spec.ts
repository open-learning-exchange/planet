import { TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { Mock, vi } from 'vitest';

import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { environment } from '../../../environments/environment';
import { CouchService, FileTransfer, savePollMs, uploadChunkBytes } from './couchdb.service';

const readBinaryString = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String.fromCharCode(...new Uint8Array(reader.result as ArrayBuffer)));
  reader.readAsArrayBuffer(blob);
});

describe('CouchService 403 alerts', () => {
  const forbidden = { status: 403, error: { error: 'forbidden', reason: 'You are not allowed to access this db.' } };

  const buildService = (get: any) => {
    const http = { get: vi.fn().mockReturnValue(get) };
    const planetMessageService = { showAlert: vi.fn() };
    return { service: new CouchService(http as any, planetMessageService as any), http, planetMessageService };
  };

  it('alerts the user on an unexpected 403', () => {
    const { service, planetMessageService } = buildService(throwError(forbidden));

    service.get('teams').subscribe({ error: () => {} });

    expect(planetMessageService.showAlert).toHaveBeenCalledTimes(1);
  });

  it('leaves an expected 403 to the caller without alerting', () => {
    const { service, planetMessageService } = buildService(throwError(forbidden));
    let error;

    service.get('teams', { suppressMessage: true }).subscribe({ error: (err) => error = err });

    expect(error).toBe(forbidden);
    expect(planetMessageService.showAlert).not.toHaveBeenCalled();
  });

  it('keeps suppressMessage out of the HTTP options', () => {
    const { service, http } = buildService(of({}));

    service.get('teams', { suppressMessage: true }).subscribe();

    const [ , opts ] = http.get.mock.calls[0];
    expect(opts.suppressMessage).toBeUndefined();
    expect(opts.withCredentials).toBe(true);
  });
});

describe('CouchService', () => {

  const file = new File([ '%PDF' ], 'a.pdf', { type: 'application/pdf' });
  let couchService: CouchService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ provideHttpClient(), provideHttpClientTesting(), { provide: PlanetMessageService, useValue: {} } ]
    });
    couchService = TestBed.inject(CouchService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    httpMock.verify();
  });

  const uploadsUrl = `${environment.gatewayAddress}/uploads`;
  const saved = { ok: true, id: 'res-1', rev: '1-a' };
  const newTransfer = (): FileTransfer & { onProgress: Mock<FileTransfer['onProgress']> } => ({ onProgress: vi.fn() });

  const startUpload = (doc, files: { [name: string]: File } = { 'a.pdf': file }, transfer = newTransfer()) => {
    const results = [];
    const errors = [];
    couchService.putDocumentWithFiles('resources', doc, files, transfer)
      .subscribe({ next: res => results.push(res), error: error => errors.push(error.status) });
    httpMock.expectOne(request => request.url.endsWith('/time')).flush(1000);
    const create = httpMock.expectOne({ method: 'POST', url: uploadsUrl });
    create.flush({ id: 'up-1' });
    return { results, errors, transfer, upload: create.request.body };
  };

  const expectChunk = (offset: number) => {
    const patch = httpMock.expectOne({ method: 'PATCH', url: `${uploadsUrl}/up-1` });
    expect(patch.request.headers.get('Upload-Offset')).toBe(`${offset}`);
    return patch;
  };

  const putWithFile = async (doc, files?: { [name: string]: File }) => {
    const { upload } = startUpload(doc, files);
    const boundary = upload.contentType.match(/^multipart\/related; boundary="(.+)"$/)[1];
    const patch = expectChunk(0);
    const [ , docPart, ...fileParts ] = (await readBinaryString(patch.request.body)).split(`--${boundary}`);
    patch.flush({ offset: upload.length, result: { status: 201, body: saved } });
    return { upload, sentDoc: JSON.parse(docPart.split('\r\n\r\n')[1]), fileParts };
  };

  it('sends the doc, listing its file as follows, ahead of the file\'s bytes in one multipart body', async () => {
    const { upload, sentDoc, fileParts } = await putWithFile({ _id: 'res-1', _rev: '1-a', _attachments: {} });

    expect(upload).toMatchObject({ db: 'resources', docId: 'res-1' });
    expect(sentDoc).toEqual({
      _id: 'res-1', _rev: '1-a', _attachments: { 'a.pdf': { follows: true, content_type: 'application/pdf', length: 4 } }
    });
    expect(fileParts).toEqual([ '\r\n\r\n%PDF\r\n', '--' ]);
  });

  it('sends no part for a kept stub and each new file\'s bytes in the order the doc lists them', async () => {
    const stub = { stub: true, content_type: 'text/html', length: 3, digest: 'md5-x', revpos: 1 };
    const files = {
      'a.css': new File([ new Uint8Array([ 0xff, 0x00, 0x0d ]) ], 'a.css', { type: 'text/css' }),
      'b.png': new File([ new Uint8Array([ 0x89, 0xfe, 0xff, 0x0a ]) ], 'b.png', { type: 'image/png' })
    };

    const { sentDoc, fileParts } = await putWithFile({ _id: 'res-1', _rev: '1-a', _attachments: { 'index.html': stub } }, files);

    expect(Object.keys(sentDoc._attachments)).toEqual([ 'index.html', 'a.css', 'b.png' ]);
    expect(sentDoc._attachments['index.html']).toEqual(stub);
    expect(fileParts).toEqual([ '\r\n\r\n\xff\x00\x0d\r\n', '\r\n\r\n\x89\xfe\xff\x0a\r\n', '--' ]);
  });

  it('writes a new doc under one generated id, the same in the upload and the body', async () => {
    const { upload, sentDoc } = await putWithFile({ title: 'A' });

    expect(sentDoc._id).toMatch(/^[0-9a-f]{32}$/);
    expect(upload.docId).toBe(sentDoc._id);
  });

  it('sends the body in chunks, then reports the save until CouchDB answers, across both reporting the bytes', () => {
    vi.useFakeTimers();
    const big = new File([ new Uint8Array(uploadChunkBytes + 10) ], 'big.mp4', { type: 'video/mp4' });
    const { results, transfer, upload } = startUpload({ _id: 'res-1' }, { 'big.mp4': big });

    const first = expectChunk(0);
    expect(first.request.body.size).toBe(uploadChunkBytes);
    expect(first.request.reportProgress).toBe(true);
    first.event({ type: HttpEventType.UploadProgress, loaded: uploadChunkBytes, total: uploadChunkBytes });
    first.flush({ offset: uploadChunkBytes });
    const last = expectChunk(uploadChunkBytes);
    expect(last.request.body.size).toBe(upload.length - uploadChunkBytes);
    last.event({ type: HttpEventType.UploadProgress, loaded: 5, total: upload.length - uploadChunkBytes });
    last.flush({ offset: upload.length, saving: true, saved: 0 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({ offset: upload.length, saving: true, saved: 100 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` })
      .flush({ offset: upload.length, saving: false, saved: upload.length, result: { status: 201, body: saved } });

    expect(transfer.onProgress.mock.calls).toEqual([
      [ uploadChunkBytes, upload.length ], [ uploadChunkBytes + 5, upload.length ], [ 0, upload.length, true ], [ 100, upload.length, true ]
    ]);
    expect(results).toEqual([ saved ]);
  });

  it('keeps checking through failed status checks while the gateway saves, until it forgets the upload', () => {
    vi.useFakeTimers();
    const { results, errors, upload } = startUpload({ _id: 'res-1' });
    expectChunk(0).flush({ offset: upload.length, saving: true, saved: 0 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({}, { status: 503, statusText: 'Service Unavailable' });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).error(new ProgressEvent('error'));
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` })
      .flush({ offset: upload.length, saving: false, saved: upload.length, result: { status: 201, body: saved } });
    expect(results).toEqual([ saved ]);

    const second = startUpload({ _id: 'res-2' });
    expectChunk(0).flush({ offset: second.upload.length, saving: true, saved: 0 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({}, { status: 404, statusText: 'Not Found' });
    expect(second.errors).toEqual([ 404 ]);
    expect(errors).toEqual([]);
  });

  it('fails when the save stops without CouchDB\'s answer, and a retry sends the empty chunk that saves again', () => {
    vi.useFakeTimers();
    const { errors, transfer, upload } = startUpload({ _id: 'res-1' });
    expectChunk(0).flush({ offset: upload.length, saving: true, saved: 0 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({ offset: upload.length, saving: false, saved: 0 });
    expect(errors.length).toBe(1);
    const results = [];

    couchService.putDocumentWithFiles('resources', { _id: 'res-1' }, { 'a.pdf': file }, transfer).subscribe(res => results.push(res));
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({ offset: upload.length, saving: false, saved: 0 });
    const again = expectChunk(upload.length);
    expect(again.request.body.size).toBe(0);
    expect(transfer.onProgress).toHaveBeenLastCalledWith(upload.length, upload.length);
    again.flush({ offset: upload.length, saving: true, saved: 0 });
    vi.advanceTimersByTime(savePollMs);
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` })
      .flush({ offset: upload.length, saving: false, saved: upload.length, result: { status: 201, body: saved } });

    expect(results).toEqual([ saved ]);
  });

  it('keeps the upload after a dropped connection, and a retry sends only what the gateway lacks', () => {
    const { errors, transfer, upload } = startUpload({ _id: 'res-1' });
    expectChunk(0).error(new ProgressEvent('error'));
    expect(errors).toEqual([ 0 ]);
    const results = [];

    couchService.putDocumentWithFiles('resources', { _id: 'res-1' }, { 'a.pdf': file }, transfer).subscribe(res => results.push(res));
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({ offset: 100 });
    const rest = expectChunk(100);
    expect(rest.request.body.size).toBe(upload.length - 100);
    rest.flush({ offset: upload.length, result: { status: 201, body: saved } });

    expect(results).toEqual([ saved ]);
  });

  it('returns the stored answer to a retry whose save landed with its response lost, sending nothing again', () => {
    const transfer = { ...newTransfer(), id: 'up-1', body: new Blob([ 'body' ]) };
    const results = [];

    couchService.putDocumentWithFiles('resources', { _id: 'res-1', _rev: '2-a' }, { 'a.pdf': file }, transfer)
      .subscribe(res => results.push(res));
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush({ offset: 4, result: { status: 201, body: saved } });

    expect(results).toEqual([ saved ]);
  });

  const conflict = (doc, landed) => {
    const upload = startUpload(doc);
    expectChunk(0).flush({ offset: 100, result: { status: 409, body: { error: 'conflict' } } });
    httpMock.expectOne(request => request.method === 'GET' && request.url.endsWith('/resources/res-1')).flush(landed);
    return upload;
  };

  it('takes a create\'s conflict as its own landed write only when it resumes an earlier attempt', () => {
    const answer = { offset: 100, result: { status: 409, body: { error: 'conflict' } } };
    const { results, errors, transfer } = startUpload({ _id: 'res-1' });
    expectChunk(0).flush(answer);
    expect(results).toEqual([]);
    expect(errors).toEqual([ 409 ]);

    transfer.id = 'up-1';
    couchService.putDocumentWithFiles('resources', { _id: 'res-1' }, { 'a.pdf': file }, transfer).subscribe(res => results.push(res));
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-1` }).flush(answer);
    httpMock.expectOne(request => request.method === 'GET' && request.url.endsWith('/resources/res-1'))
      .flush({ _id: 'res-1', _rev: '1-b', _attachments: { 'a.pdf': { stub: true, length: 4, revpos: 1 } } });

    expect(results).toEqual([ { ok: true, id: 'res-1', rev: '1-b' } ]);
  });

  it('takes an edit\'s conflict as its own landed write when the next revision holds its files from that revision', () => {
    const landed = { _id: 'res-1', _rev: '3-b', _attachments: { 'a.pdf': { stub: true, length: 4, revpos: 3 } } };
    const { results, errors } = conflict({ _id: 'res-1', _rev: '2-a' }, landed);

    expect(results).toEqual([ { ok: true, id: 'res-1', rev: '3-b' } ]);
    expect(errors).toEqual([]);
  });

  it('passes a conflict on when the landed doc holds other files, and a retry starts a new upload', () => {
    const landed = { _id: 'res-1', _rev: '3-b', _attachments: { 'a.pdf': { stub: true, length: 9, revpos: 3 } } };
    const { results, errors, transfer } = conflict({ _id: 'res-1', _rev: '2-a' }, landed);

    expect(results).toEqual([]);
    expect(errors).toEqual([ 409 ]);
    expect(transfer.id).toBeUndefined();
  });

  it('starts a new upload on a retry once the gateway no longer knows the old one', () => {
    const transfer = { ...newTransfer(), id: 'up-0', body: new Blob([ 'body' ]) };
    const results = [];

    couchService.putDocumentWithFiles('resources', { _id: 'res-1' }, { 'a.pdf': file }, transfer).subscribe(res => results.push(res));
    httpMock.expectOne({ method: 'GET', url: `${uploadsUrl}/up-0` }).flush({}, { status: 404, statusText: 'Not Found' });
    httpMock.expectOne(request => request.url.endsWith('/time')).flush(1000);
    httpMock.expectOne({ method: 'POST', url: uploadsUrl }).flush({ id: 'up-1' });
    expectChunk(0).flush({ offset: 100, result: { status: 201, body: saved } });

    expect(results).toEqual([ saved ]);
    expect(transfer.id).toBe('up-1');
  });

  it('returns the bulk docs response without failing', () => {
    let result: any;
    couchService.bulkDocs('tags', []).subscribe(res => result = res);
    httpMock.expectOne(request => request.url.endsWith('/time')).flush(1000);
    httpMock.expectOne(request => request.url.endsWith('/tags/_bulk_docs')).flush([]);

    expect(result.res).toEqual([]);
  });

  it('reads the id and rev of a gateway update from its CouchDB response', () => {
    let result: any;
    couchService.updateDocumentGateway('/currency', { name: 'a' }).subscribe(res => result = res);
    httpMock.expectOne(request => request.url.endsWith('/time')).flush(1000);
    httpMock.expectOne(environment.gatewayAddress + '/currency').flush({ couchDBResponse: { id: 'doc-1', rev: '1-a' } });

    expect(result.doc).toEqual(expect.objectContaining({ _id: 'doc-1', _rev: '1-a' }));
  });
});

describe('CouchService findAll', () => {
  let service: CouchService;
  let http: HttpTestingController;
  const url = environment.couchAddress + '/courses/_find';
  const docs = (count: number) => Array.from({ length: count }, (_, i) => ({ _id: `${i}` }));

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [ provideHttpClient(), provideHttpClientTesting() ] });
    service = TestBed.inject(CouchService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('stops at a short page without another request', () => {
    let result: any[];
    service.findAll('courses', { selector: {}, limit: 2 }).subscribe(res => result = res);

    http.expectOne(url).flush({ docs: docs(1), bookmark: 'a' });

    expect(result.length).toBe(1);
  });

  it('follows the bookmark after a full page', () => {
    let result: any[];
    service.findAll('courses', { selector: {}, limit: 2 }).subscribe(res => result = res);

    http.expectOne(url).flush({ docs: docs(2), bookmark: 'a' });
    const second = http.expectOne(url);
    second.flush({ docs: docs(2), bookmark: 'b' });
    const third = http.expectOne(url);
    third.flush({ docs: [], bookmark: 'b' });

    expect(second.request.body).toContain('"bookmark":"a"');
    expect(third.request.body).toContain('"bookmark":"b"');
    expect(result.length).toBe(4);
  });

  it('asks for 1000 docs per page when the query has no limit', () => {
    let result: any[];
    service.findAll('courses', { selector: {} }).subscribe(res => result = res);

    const first = http.expectOne(url);
    first.flush({ docs: docs(25), bookmark: 'a' });

    expect(first.request.body).toContain('"limit":1000');
    expect(result.length).toBe(25);
  });

  it('passes a failed first page to the caller', () => {
    let error: any;
    service.findAll('courses', { selector: {}, limit: 2 }).subscribe({ error: err => error = err });

    http.expectOne(url).flush({ error: 'no_usable_index' }, { status: 400, statusText: 'Bad Request' });

    expect(error.status).toBe(400);
  });

  it('passes a failed later page to the caller', () => {
    let error: any;
    service.findAll('courses', { selector: {}, limit: 2 }).subscribe({ error: err => error = err });

    http.expectOne(url).flush({ docs: docs(2), bookmark: 'a' });
    http.expectOne(url).flush({ error: 'timeout' }, { status: 500, statusText: 'Server Error' });

    expect(error.status).toBe(500);
  });
});
