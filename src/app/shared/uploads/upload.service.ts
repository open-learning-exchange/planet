import { Injectable, computed, signal } from '@angular/core';
import { EMPTY, Observable, Subject, merge, of } from 'rxjs';
import { catchError, concatMap, filter, finalize, map, take, takeUntil, tap } from 'rxjs/operators';

import { FileTransfer } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

export type UploadStatus = 'waiting' | 'uploading' | 'saving' | 'failed' | 'saved';

export interface Upload {
  id: number;
  docId: string;
  label: string;
  link: string;
  bytes: number;
  loaded: number;
  status: UploadStatus;
  stalled: boolean;
  transfer: FileTransfer;
  save: (transfer: FileTransfer) => Observable<unknown>;
}

export const stallSeconds = 30;
const isActive = (upload: Upload) => [ 'waiting', 'uploading', 'saving' ].includes(upload.status);

@Injectable({
  providedIn: 'root'
})
export class UploadService {

  private list = signal<Upload[]>([]);
  uploads = this.list.asReadonly();
  busy = computed(() => this.list().some(isActive));
  private startedUpload = new Subject<string>();
  started$ = this.startedUpload.asObservable();
  private savedUpload = new Subject<string>();
  saved$ = this.savedUpload.asObservable();
  private queue = new Subject<number>();
  private cancelled = new Subject<number>();
  private removedUpload = new Subject<string>();
  private nextId = 0;
  private stallTimer: ReturnType<typeof setTimeout>;
  private wakeLock: WakeLockSentinel | null = null;

  constructor(private planetMessageService: PlanetMessageService) {
    this.queue.pipe(concatMap(id => this.run(id))).subscribe();
    document.addEventListener('visibilitychange', () => this.holdWakeLock());
  }

  start({ docId, label, link, bytes, save }: Pick<Upload, 'docId' | 'label' | 'link' | 'bytes' | 'save'>) {
    const id = this.nextId++;
    const transfer = { onProgress: (loaded: number, total: number, saving = false) => this.progress(id, loaded, total, saving) };
    this.list.update(list => [ ...list, { id, docId, label, link, bytes, transfer, save, loaded: 0, status: 'waiting', stalled: false } ]);
    this.queue.next(id);
    this.startedUpload.next(docId);
  }

  isPending(docId: string) {
    return this.list().some(upload => upload.docId === docId && isActive(upload));
  }

  // True once the doc's upload saves, false if it is removed first
  whenSaved(docId: string): Observable<boolean> {
    return this.list().some(upload => upload.docId === docId && upload.status !== 'saved') ?
      merge(
        this.saved$.pipe(filter(savedId => savedId === docId), map(() => true)),
        this.removedUpload.pipe(filter(removedId => removedId === docId), map(() => false))
      ).pipe(take(1)) :
      of(true);
  }

  retry(id: number) {
    this.patch(id, { status: 'waiting', loaded: 0, stalled: false });
    this.queue.next(id);
  }

  remove(id: number) {
    const upload = this.list().find(item => item.id === id);
    this.list.update(list => list.filter(item => item.id !== id));
    this.cancelled.next(id);
    // A newer upload of the same doc keeps its wait going
    if (upload.status !== 'saved' && !this.list().some(item => item.docId === upload.docId && item.status !== 'saved')) {
      this.removedUpload.next(upload.docId);
    }
  }

  clear() {
    const unsaved = this.list().filter(upload => upload.status !== 'saved');
    this.list.set([]);
    unsaved.forEach(upload => this.removedUpload.next(upload.docId));
  }

  private run(id: number) {
    const upload = this.list().find(item => item.id === id);
    if (upload?.status !== 'waiting') {
      return EMPTY;
    }
    this.patch(id, { status: 'uploading' });
    this.holdWakeLock();
    this.watchForStall(id);
    return upload.save(upload.transfer).pipe(
      tap({
        complete: () => {
          this.patch(id, { status: 'saved' });
          this.savedUpload.next(upload.docId);
        },
        error: () => {
          this.patch(id, { status: 'failed', stalled: false });
          this.planetMessageService.showAlert($localize`Upload failed: ${upload.label}`);
        }
      }),
      catchError(() => EMPTY),
      takeUntil(this.cancelled.pipe(filter(cancelledId => cancelledId === id))),
      finalize(() => {
        clearTimeout(this.stallTimer);
        if (!this.busy()) {
          this.wakeLock?.release();
        }
      })
    );
  }

  private progress(id: number, loaded: number, total: number, saving: boolean) {
    if (saving || loaded === total) {
      // The gateway starts saving once every byte is out, so Cancel goes then and the saving bar starts at 0
      this.patch(id, { loaded: saving ? loaded : 0, bytes: total, stalled: false, status: 'saving' });
      clearTimeout(this.stallTimer);
    } else {
      this.patch(id, { loaded, bytes: total, stalled: false, status: 'uploading' });
      this.watchForStall(id);
    }
  }

  private watchForStall(id: number) {
    clearTimeout(this.stallTimer);
    this.stallTimer = setTimeout(() => {
      this.patch(id, { stalled: true });
      this.planetMessageService.showMessage($localize`No upload progress for ${stallSeconds} s, check your connection`);
    }, stallSeconds * 1000);
  }

  private holdWakeLock() {
    if (!this.busy() || this.wakeLock || document.visibilityState !== 'visible' || !navigator.wakeLock) {
      return;
    }
    navigator.wakeLock.request('screen').then(lock => {
      this.wakeLock = lock;
      lock.addEventListener('release', () => this.wakeLock = null);
    }, () => {});
  }

  private patch(id: number, changes: Partial<Upload>) {
    this.list.update(list => list.map(upload => upload.id === id ? { ...upload, ...changes } : upload));
  }

}
