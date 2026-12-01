import { Component, Inject, ViewChild } from '@angular/core';
import {
  MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose
} from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';

import { CsvTableComponent } from './csv-table.component';

export interface CsvPreviewDialogData {
  title: string;
  columns: string[];
  rows: Array<Record<string, any>>;
  sortable: boolean;
}

@Component({
  templateUrl: './csv-preview-dialog.component.html',
  styles: [ `
    h1 { white-space: pre-line; }
    mat-dialog-content { display: flex; flex-direction: column; gap: 0.5rem; }
  ` ],
  imports: [ MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose, MatButton, CsvTableComponent ]
})
export class CsvPreviewDialogComponent {

  @ViewChild(CsvTableComponent) table: CsvTableComponent;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: CsvPreviewDialogData,
    private dialogRef: MatDialogRef<CsvPreviewDialogComponent>
  ) {}

  download() {
    this.dialogRef.close(this.table.sortedRows());
  }

}
