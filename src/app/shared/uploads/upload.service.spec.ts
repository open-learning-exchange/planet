import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { vi } from 'vitest';

import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UploadService } from './upload.service';

describe('UploadService', () => {

  let service: UploadService;
  let saves: { onProgress: (loaded: number, total: number) => void, result: Subject<unknown>, unsubscribed: boolean }[];

  const start = (label: string) => service.start({
    docId: label, label, link: '/resources', bytes: 100,
    save: (onProgress) => new Observable(subscriber => {
      const save = { onProgress, result: new Subject<unknown>(), unsubscribed: false };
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

    saves[0].onProgress(100, 120);
    expect(service.uploads()[0]).toMatchObject({ loaded: 100, bytes: 120, status: 'uploading' });
    saves[0].onProgress(120, 120);
    expect(statuses()).toEqual([ 'saving', 'waiting' ]);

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
    service.whenSaved('a').subscribe(id => saved.push(id));
    service.whenSaved('other').subscribe(id => saved.push(id));
    expect(service.isPending('a')).toBe(true);
    expect(saved).toEqual([ 'other' ]);

    saves[0].result.complete();

    expect(service.isPending('a')).toBe(false);
    expect(saved).toEqual([ 'other', 'a' ]);
  });

  it('flags an upload that sends nothing for 30 seconds, until bytes move again', () => {
    vi.useFakeTimers();
    start('a');

    vi.advanceTimersByTime(29_000);
    expect(service.uploads()[0].stalled).toBe(false);
    vi.advanceTimersByTime(1_000);
    expect(service.uploads()[0].stalled).toBe(true);

    saves[0].onProgress(10, 100);
    expect(service.uploads()[0].stalled).toBe(false);
  });

});
