import { Component, HostListener, ViewChild, computed } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { MatIconButton, MatButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuTrigger, MatMenu } from '@angular/material/menu';
import { MatBadge } from '@angular/material/badge';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatProgressBar } from '@angular/material/progress-bar';

import { formatBytes } from '@shared/utils';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { UploadService, stallSeconds } from './upload.service';

@Component({
  selector: 'planet-upload-indicator',
  templateUrl: './upload-indicator.component.html',
  styleUrls: [ './upload-indicator.component.scss' ],
  imports: [
    RouterLink, MatIconButton, MatButton, MatAnchor, MatIcon, MatMenuTrigger, MatMenu, MatBadge, MatProgressSpinner, MatProgressBar
  ]
})
export class UploadIndicatorComponent {

  @ViewChild(MatMenuTrigger) menuTrigger?: MatMenuTrigger;
  readonly formatBytes = formatBytes;
  readonly stallSeconds = stallSeconds;
  uploads = this.uploadService.uploads;
  busy = this.uploadService.busy;
  pending = computed(() => this.uploads().filter(upload => upload.status === 'waiting' || upload.status === 'uploading').length);
  current = computed(() => this.uploads().find(upload => upload.status === 'uploading' || upload.status === 'saving'));
  // The ring shows the most urgent state: a failure, then a stall, then the running upload
  state = computed(() => {
    if (this.uploads().some(upload => upload.status === 'failed')) {
      return 'failed';
    }
    return this.current()?.stalled ? 'stalled' : this.busy() ? 'busy' : 'saved';
  });

  constructor(private uploadService: UploadService) {
    // The member has just been moved off the form, so show where the upload went; the timeout lets the button render first
    this.uploadService.started$.pipe(takeUntilDestroyed()).subscribe(() => setTimeout(() => this.menuTrigger?.openMenu()));
  }

  percent(upload: { loaded: number, bytes: number }) {
    return Math.floor(100 * upload.loaded / upload.bytes);
  }

  retry(event: Event, id: number) {
    event.stopPropagation();
    this.uploadService.retry(id);
  }

  remove(event: Event, id: number) {
    event.stopPropagation();
    this.uploadService.remove(id);
  }

  clear() {
    this.uploadService.clear();
  }

  @HostListener('window:beforeunload', [ '$event' ])
  unloadNotification($event: BeforeUnloadEvent): void {
    if (this.busy()) {
      $event.returnValue = warningMsg;
    }
  }

}
