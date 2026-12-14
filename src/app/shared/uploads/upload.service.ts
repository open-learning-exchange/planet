import { Injectable, computed, signal } from '@angular/core';
import { EMPTY, Observable, Subject, of } from 'rxjs';
import { catchError, concatMap, filter, finalize, take, takeUntil, tap } from 'rxjs/operators';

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
  save: (onProgress: (loaded: number, total: number) => void) => Observable<unknown>;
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
  private nextId = 0;
  private stallTimer: ReturnType<typeof setTimeout>;
  private wakeLock: WakeLockSentinel | null = null;

  constructor(private planetMessageService: PlanetMessageService) {
    // One upload at a time: parallel uploads split a slow uplink, so each takes longer and more of them hit a timeout
    this.queue.pipe(concatMap(id => this.run(id))).subscribe();
    document.addEventListener('visibilitychange', () => this.holdWakeLock());
  }

  start({ docId, label, link, bytes, save }: Pick<Upload, 'docId' | 'label' | 'link' | 'bytes' | 'save'>) {
    const id = this.nextId++;
    this.list.update(list => [ ...list, { id, docId, label, link, bytes, save, loaded: 0, status: 'waiting', stalled: false } ]);
    this.queue.next(id);
    this.startedUpload.next(docId);
  }

  isPending(docId: string) {
    return this.list().some(upload => upload.docId === docId && isActive(upload));
  }

  // Emits once the doc's upload has saved, at once if it has none still to save
  whenSaved(docId: string) {
    return this.list().some(upload => upload.docId === docId && upload.status !== 'saved') ?
      this.saved$.pipe(filter(savedId => savedId === docId), take(1)) :
      of(docId);
  }

  retry(id: number) {
    this.patch(id, { status: 'waiting', loaded: 0, stalled: false });
    this.queue.next(id);
  }

  remove(id: number) {
    this.list.update(list => list.filter(upload => upload.id !== id));
    this.cancelled.next(id);
  }

  clear() {
    this.list.set([]);
  }

  private run(id: number) {
    const upload = this.list().find(item => item.id === id);
    if (upload?.status !== 'waiting') {
      return EMPTY;
    }
    this.patch(id, { status: 'uploading' });
    this.holdWakeLock();
    this.watchForStall(id);
    return upload.save((loaded, total) => this.progress(id, loaded, total)).pipe(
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

  private progress(id: number, loaded: number, total: number) {
    const sent = loaded === total;
    this.patch(id, { loaded, bytes: total, stalled: false, status: sent ? 'saving' : 'uploading' });
    if (sent) {
      clearTimeout(this.stallTimer);
    } else {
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

  // A phone that locks its screen can suspend the tab, and the upload with it. Only https pages get a wake lock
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
