import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { vi } from 'vitest';

import { FileTransfer } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UploadService } from './upload.service';

describe('UploadService', () => {

  let service: UploadService;
  let saves: { transfer: FileTransfer, result: Subject<unknown>, unsubscribed: boolean }[];

  const start = (label: string) => service.start({
    docId: label, label, link: '/resources', bytes: 100,
    save: (transfer) => new Observable(subscriber => {
      const save = { transfer, result: new Subject<unknown>(), unsubscribed: false };
      saves.push(save);
      const subscription = save.result.subscribe(subscriber);
      return () => {
        save.unsubscribed = true;
        subscription.unsubscribe();
      };
    })
  });
  const statuses = () => service.uploads().map(upload => upload.status);

  beforeEach(() => {
    saves = [];
    TestBed.configureTestingModule({
      providers: [ { provide: PlanetMessageService, useValue: { showMessage: vi.fn(), showAlert: vi.fn() } } ]
    });
    service = TestBed.inject(UploadService);
  });

  afterEach(() => vi.useRealTimers());

  it('runs one upload at a time, saving once every byte is sent', () => {
    const saved = [];
    service.saved$.subscribe(docId => saved.push(docId));
    start('a');
    start('b');
    expect(statuses()).toEqual([ 'uploading', 'waiting' ]);

    saves[0].transfer.onProgress(100, 120);
    expect(service.uploads()[0]).toMatchObject({ loaded: 100, bytes: 120, status: 'uploading' });
    saves[0].transfer.onProgress(120, 120);
    expect(service.uploads()[0]).toMatchObject({ loaded: 0, status: 'saving' });
    saves[0].transfer.onProgress(30, 120, true);
    expect(service.uploads()[0]).toMatchObject({ loaded: 30, bytes: 120, status: 'saving' });

    saves[0].result.complete();
    expect(statuses()).toEqual([ 'saved', 'uploading' ]);
    expect(service.busy()).toBe(true);
    saves[1].result.complete();
    expect(service.busy()).toBe(false);
    expect(saved).toEqual([ 'a', 'b' ]);
  });

  it('keeps a failed upload for a retry and moves on to the next', () => {
    start('a');
    start('b');

    saves[0].result.error({ status: 0 });
    expect(statuses()).toEqual([ 'failed', 'uploading' ]);

    service.retry(service.uploads()[0].id);
    saves[1].result.complete();
    expect(statuses()).toEqual([ 'uploading', 'saved' ]);
    expect(saves.length).toBe(3);
    expect(saves[2].transfer).toBe(saves[0].transfer);
  });

  it('cancelling the running upload aborts its save and starts the next', () => {
    start('a');
    start('b');

    service.remove(service.uploads()[0].id);

    expect(saves[0].unsubscribed).toBe(true);
    expect(statuses()).toEqual([ 'uploading' ]);
  });

  it('says when a doc\'s upload has saved, and that a doc with none is saved already', () => {
    const saved = [];
    start('a');
    service.whenSaved('a').subscribe(isSaved => saved.push([ 'a', isSaved ]));
    service.whenSaved('other').subscribe(isSaved => saved.push([ 'other', isSaved ]));
    expect(service.isPending('a')).toBe(true);
    expect(saved).toEqual([ [ 'other', true ] ]);

    saves[0].result.complete();

    expect(service.isPending('a')).toBe(false);
    expect(saved).toEqual([ [ 'other', true ], [ 'a', true ] ]);
  });

  it('ends the wait for a doc whose failed upload is removed, as not saved', () => {
    const saved = [];
    start('a');
    service.whenSaved('a').subscribe(isSaved => saved.push(isSaved));
    saves[0].result.error({ status: 0 });

    service.remove(service.uploads()[0].id);

    expect(saved).toEqual([ false ]);
  });

  it('keeps waiting for a newer upload of the doc when an older failed one is removed', () => {
    const saved = [];
    start('a');
    saves[0].result.error({ status: 0 });
    start('a');
    service.whenSaved('a').subscribe(isSaved => saved.push(isSaved));

    service.remove(service.uploads()[0].id);
    expect(saved).toEqual([]);
    saves[1].result.complete();

    expect(saved).toEqual([ true ]);
  });

  it('ends the wait for a doc whose failed upload is cleared, as not saved', () => {
    const saved = [];
    start('a');
    service.whenSaved('a').subscribe(isSaved => saved.push(isSaved));
    saves[0].result.error({ status: 0 });

    service.clear();

    expect(saved).toEqual([ false ]);
  });

  it('flags an upload that sends nothing for 30 seconds, until bytes move again', () => {
    vi.useFakeTimers();
    start('a');

    vi.advanceTimersByTime(29_000);
    expect(service.uploads()[0].stalled).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(service.uploads()[0].stalled).toBe(true);

    saves[0].transfer.onProgress(10, 100);
    expect(service.uploads()[0].stalled).toBe(false);
  });

});
