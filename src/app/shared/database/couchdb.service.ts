import { Injectable } from '@angular/core';
import { HttpHeaders, HttpClient, HttpRequest, HttpEvent, HttpEventType, HttpResponse, HttpErrorResponse } from '@angular/common/http';
import { Observable, of, empty, throwError, forkJoin, timer } from 'rxjs';
import { catchError, map, expand, toArray, flatMap, switchMap, tap, filter, retry } from 'rxjs/operators';

import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { normalizedContentType } from '@shared/utils';

import { environment } from '../../../environments/environment';
import { findDocuments } from './mango-queries';

class DatePlaceholder {}

export const uploadChunkBytes = 5 * 1024 * 1024;

export const savePollMs = 2000;
const savePollRetries = 15;

export interface FileTransfer {
  onProgress: (loaded: number, total: number, saving?: boolean) => void;
  id?: string;
  body?: Blob;
}

interface UploadResult {
  status: number;
  body: any;
}

interface UploadPosition {
  offset: number;
  saving: boolean;
  saved: number;
  result?: UploadResult;
}

@Injectable({
  providedIn: 'root'
})
export class CouchService {
  private headers = new HttpHeaders().set('Content-Type', 'application/json');
  private defaultOpts = { headers: this.headers, withCredentials: true };
  private baseUrl = environment.couchAddress;
  private gatewayUrl = environment.gatewayAddress;
  private reqNum = 0;
  datePlaceholder = new DatePlaceholder();

  constructor(
    private http: HttpClient,
    private planetMessageService: PlanetMessageService
  ) {}

  private setOpts(opts: any = {}) {
    const { domain, protocol, suppressMessage, ...httpOpts } = opts;
    return [ domain, protocol, Object.assign({}, this.defaultOpts, httpOpts) || this.defaultOpts, suppressMessage ];
  }

  private couchDBReq(type: string, db: string, [ domain, protocol, opts, suppressMessage ]: any[], data?: any) {
    const url = (domain ? (protocol || environment.parentProtocol) + '://' + domain : this.baseUrl) + '/' + db;
    let httpReq: Observable<any>;
    if (type === 'post' || type === 'put') {
      httpReq = this.http[type](url, data, opts);
    } else {
      httpReq = this.http[type](url, opts);
    }
    this.reqNum++;
    return this.formatHttpReq(httpReq, suppressMessage);
  }

  formatHttpReq(httpReq: Observable<any>, suppressMessage = false) {
    return httpReq
      .pipe(catchError(err => {
        if (err.status === 403 && !suppressMessage) {
          this.planetMessageService.showAlert($localize`You are not authorized. Please contact administrator.`);
        }
        return throwError(err);
      }));
  }

  put(db: string, data: any, opts?: any): Observable<any> {
    return this.couchDBReq('put', db, this.setOpts(opts), JSON.stringify(data) || '');
  }

  post(db: string, data: any, opts?: any): Observable<any> {
    return this.couchDBReq('post', db, this.setOpts(opts), JSON.stringify(data) || '');
  }

  gatewayPost(url: string, data: any) {
    return this.formatHttpReq(this.http.post(`${this.gatewayUrl}${url}`, data, this.defaultOpts));
  }

  get(db: string, opts?: any): Observable<any> {
    return this.couchDBReq('get', db, this.setOpts(opts));
  }

  delete(db: string, opts?: any): Observable<any> {
    return this.couchDBReq('delete', db, this.setOpts(opts));
  }

  getAttachment(url: string, opts?: any): Observable<Blob> {
    const [ , , httpOpts ] = this.setOpts(opts);
    return this.formatHttpReq(this.http.get(url, { ...httpOpts, responseType: 'blob' as const })) as Observable<Blob>;
  }

  putDocumentWithFiles(db: string, doc: any, files: { [name: string]: File }, transfer: FileTransfer) {
    const resumed = !!transfer.id;
    const position: Observable<UploadPosition> = resumed ?
      this.uploadPosition(transfer.id).pipe(
        catchError(error => error.status === 404 ? this.startTransfer(db, doc, files, transfer) : throwError(() => error))
      ) :
      this.startTransfer(db, doc, files, transfer);
    return this.formatHttpReq(position.pipe(
      switchMap(start => this.sendFrom(transfer, start)),
      switchMap(({ status, body }) => {
        if (status < 300) {
          return of(body);
        }
        transfer.id = undefined;
        return throwError(() => new HttpErrorResponse({ status, error: body }));
      })
    )).pipe(
      // A first attempt's conflict on a new doc is another tab's save, not this one's
      catchError(error => error.status === 409 && (doc._rev || resumed) ?
        this.landedEdit(db, doc, files, error) :
        throwError(() => error)
      )
    );
  }

  private landedEdit(db: string, doc: any, files: { [name: string]: File }, conflict) {
    return this.get(`${db}/${encodeURIComponent(doc._id)}`).pipe(switchMap((landed: any) => {
      const generation = parseInt(landed._rev, 10);
      const holdsFiles = Object.entries(files).every(([ name, file ]) =>
        landed._attachments?.[name]?.length === file.size && landed._attachments[name].revpos === generation
      );
      return generation === parseInt(doc._rev ?? '0', 10) + 1 && holdsFiles ?
        of({ ok: true, id: landed._id, rev: landed._rev }) :
        throwError(() => conflict);
    }));
  }

  private uploadPosition(id: string) {
    return this.http.get<UploadPosition>(`${this.gatewayUrl}/uploads/${id}`, { withCredentials: true });
  }

  private startTransfer(db: string, doc: any, files: { [name: string]: File }, transfer: FileTransfer) {
    const boundary = this.randomId();
    return this.currentTime().pipe(
      switchMap((date) => {
        const _attachments = {
          ...doc._attachments,
          ...Object.fromEntries(Object.entries(files).map(([ name, file ]) =>
            [ name, { follows: true, content_type: normalizedContentType(file), length: file.size } ]
          ))
        };
        const docWithFiles = { ...this.fillInDateFields(doc, date), _id: doc._id || this.randomId(), _attachments };
        // CouchDB pairs the file parts with the follows entries in the order the JSON lists them
        transfer.body = new Blob([
          `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(docWithFiles)}\r\n`,
          ...Object.keys(_attachments).filter(name => Object.hasOwn(files, name))
            .flatMap(name => [ `--${boundary}\r\n\r\n`, files[name], '\r\n' ]),
          `--${boundary}--`
        ]);
        const contentType = `multipart/related; boundary="${boundary}"`;
        const upload = { db, docId: docWithFiles._id, contentType, length: transfer.body.size };
        return this.http.post<{ id: string }>(`${this.gatewayUrl}/uploads`, upload, this.defaultOpts);
      }),
      map(({ id }) => {
        transfer.id = id;
        return { offset: 0, saving: false, saved: 0 };
      })
    );
  }

  private sendFrom(transfer: FileTransfer, { offset, saving, saved, result }: UploadPosition): Observable<UploadResult> {
    const size = transfer.body.size;
    if (result) {
      return of(result);
    }
    if (saving) {
      transfer.onProgress(saved, size, true);
      return timer(savePollMs).pipe(
        switchMap(() => this.uploadPosition(transfer.id).pipe(
          retry({ count: savePollRetries, delay: error => error.status === 404 ? throwError(() => error) : timer(savePollMs) })
        )),
        switchMap(next => next.saving || next.result ? this.sendFrom(transfer, next) : throwError(() => new Error('The save stopped')))
      );
    }
    if (offset === size) {
      transfer.onProgress(size, size);
    }
    return this.http.patch<UploadPosition>(
      `${this.gatewayUrl}/uploads/${transfer.id}`,
      transfer.body.slice(offset, Math.min(offset + uploadChunkBytes, size)),
      {
        headers: { 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': `${offset}` },
        withCredentials: true, observe: 'events', reportProgress: true
      }
    ).pipe(
      tap((event: HttpEvent<UploadPosition>) => {
        if (event.type === HttpEventType.UploadProgress) {
          transfer.onProgress(offset + event.loaded, size);
        }
      }),
      filter((event): event is HttpResponse<UploadPosition> => event.type === HttpEventType.Response),
      switchMap(response => this.sendFrom(transfer, response.body))
    );
  }

  randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  private updateDocumentWithTimeStamps(updateFn: (url: string, doc: any, opts?: any) => Observable<any>, db: string, doc: any, opts?: any) {
    let docWithDate: any;
    return this.currentTime().pipe(
      switchMap((date) => {
        docWithDate = this.fillInDateFields(doc, date, opts && opts.utcKeys);
        return updateFn(db, docWithDate, opts);
      }),
      map((res: any) => ({
        ...res,
        res,
        doc: { ...docWithDate, _rev: res.rev || res.couchDBResponse?.rev, _id: res.id || res.couchDBResponse?.id }
      }))
    );
  }

  updateDocument(db: string, doc: any, opts?: any) {
    return this.updateDocumentWithTimeStamps(this.post.bind(this), db, doc, opts);
  }

  updateDocumentGateway(url: string, doc: any) {
    return this.updateDocumentWithTimeStamps(this.gatewayPost.bind(this), url, doc);
  }

  localComparison(db: string, parentDocs: any[]) {
    return this.findAll(db, findDocuments({ _id: { $gt: null } }, 0, 0, 1000)).pipe(map((localDocs) => parentDocs.map((parentDoc) => {
      const localDoc: any = localDocs.find((doc: any) => doc._id === parentDoc._id);
      return {
        ...parentDoc,
        localStatus: localDoc !== undefined ? this.compareRev(parentDoc._rev, localDoc._rev) : 0
      };
    })));
  }

  findAll(db: string, query: any = { selector: { _id: { $gt: null } }, limit: 1000 }, opts?: any) {
    return this.findAllRequest(db, query, opts).pipe(flatMap(({ docs }) => docs), toArray());
  }

  findAllStream(db: string, query: any = { selector: { _id: { $gt: null } }, limit: 1000 }, opts?: any) {
    return this.findAllRequest(db, query, opts).pipe(map(({ docs }) => docs));
  }

  findAttachmentsByIds(ids: string[], opts?: any) {
    const uniqueIds = Array.from(new Set((ids || []).filter(id => !!id)));
    if (uniqueIds.length === 0) {
      return of([]);
    }
    const chunkSize = 50;
    const queries = [];
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      queries.push(
        this.findAll('attachments', findDocuments({ _id: { $in: chunk } }, 0, 0, chunk.length), opts)
      );
    }
    return forkJoin(queries).pipe(
      map((results: any[]) => results.reduce((acc: any[], docs: any[]) => acc.concat(docs), []))
    );
  }

  findPage(db: string, query: any, opts?: any): Observable<{ docs: any[], bookmark: string }> {
    return this.post(db + '/_find', query, opts);
  }

  private findAllRequest(db: string, query: any, opts: any) {
    const paged = { ...query, limit: query.limit || 1000 };
    return this.findPage(db, paged, opts).pipe(
      expand((res) => res.docs.length < paged.limit ? empty() : this.findPage(db, { ...paged, bookmark: res.bookmark }, opts))
    );
  }

  bulkGet(db: string, ids: string[], opts?: any) {
    const docs = ids.map(id => ({ id }));
    const revNum = doc => +(doc._rev.split('-')[0]);
    return this.post(db + '/_bulk_get', { docs }, opts).pipe(
      map((response: any) => response.results
        .map((result: any) => result.docs.reduce((maxDoc, { ok: doc }) => revNum(maxDoc) > revNum(doc) ? maxDoc : doc, { _rev: '0-0' }))
        .filter((doc: any) => doc !== undefined && doc._deleted !== true)
      )
    );
  }

  bulkDocs(db: string, docs: any[], opts?: any) {
    return this.updateDocument(db + '/_bulk_docs', { docs }, opts);
  }

  stream(method: string, db: string) {
    const url = this.baseUrl + '/' + db;
    const req = new HttpRequest(method, url, {
      reportProgress: true
    });
    return this.http.request(req);
  }

  getTags(db: string, opts?: any) {
    return this.couchDBReq('get', db + '/_design/' + db + '/_view/count_tags?group=true', this.setOpts(opts)).pipe(
      map((res: any) => res.rows.sort((a, b) => b.value - a.value))
    );
  }

  getUrl(url: string, reqOpts?: any) {
    const [ domainWithPort = '', protocol, opts ] = this.setOpts(reqOpts);
    const domain = domainWithPort ? domainWithPort.split(':')[0].split('/db')[0] : '';
    const urlPrefix = domain ?
      (protocol || environment.parentProtocol) + '://' + domain :
      window.location.origin;
    return this.http.get(urlPrefix + '/' + url, opts).pipe(
      map((response: any) => {
        if (typeof response === 'string' && response.trimStart().startsWith('<!')) {
          throw new Error('Received HTML instead of expected response');
        }
        return response;
      })
    );
  }

  private compareRev(parent, local) {
    if (parent === local) {
      return 'match';
    }
    local = parseInt(local.split('-')[0], 10);
    parent = parseInt(parent.split('-')[0], 10);
    return (local < parent) ? 'newerAvailable' : (local > parent) ? 'parentOlder' : 'mismatch';
  }

  currentTime() {
    return this.getUrl('time').pipe(catchError(() => of(Date.now())));
  }

  fillInDateFields(data, date, utcKeys: string[] = [], propertyKey = '') {
    switch (data && data.constructor) {
      case DatePlaceholder:
        return date;
      case Array:
        return data.map((item) => this.fillInDateFields(item, date, utcKeys, propertyKey));
      case Object:
        return Object.entries(data).reduce((dataWithDate, [ key, value ]) => {
          dataWithDate[key] = this.fillInDateFields(value, date, utcKeys, key);
          return dataWithDate;
        }, {});
      default:
        return utcKeys.indexOf(propertyKey) > -1 ? this.dateConversion(data) : data;
    }
  }

  checkAuthorization(db, opts?) {
    return this.get(db, opts).pipe(
      catchError((err) => err.error === 'forbidden' ? of(false) : throwError(err)),
      map((res) => res !== false)
    );
  }

  dateConversion(date: number | Date) {
    const localDate = new Date(date);
    return Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate());
  }

}
