import { Component, Inject, Signal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle } from '@angular/material/dialog';
import { CouchService } from '@shared/database/couchdb.service';

@Component({
  templateUrl: './dialogs-loading.component.html',
  styles: [`
    :host {
      display: grid;
      align-items: center;
      justify-items: center;
      justify-content: center;
      overflow: hidden;
      grid-template-rows: 1fr 200px;
      grid-template-columns: 200px;
      padding: 24px;
    }
    .logo-spinner {
      animation: loading-icon-linear-rotate 4s linear infinite;
    }
    @keyframes loading-icon-linear-rotate {
      0% { transform: rotate(0); }
      100% { transform: rotate(360deg); }
    }
  `],
  imports: [MatDialogTitle]
})

export class DialogsLoadingComponent {
  constructor(
    public dialogRef: MatDialogRef<DialogsLoadingComponent>,
    public couchService: CouchService,
    @Inject(MAT_DIALOG_DATA) public data: { status: Signal<string | null> } | null
  ) { }
}
