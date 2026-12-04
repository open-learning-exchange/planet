import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { CsvPreviewDialogComponent } from './csv-preview-dialog.component';

describe('CsvPreviewDialogComponent', () => {
  it('shows the counts and closes with the rows in their current sort order on Download', () => {
    const dialogRef = { close: vi.fn() };
    const data = { title: 'Report', columns: [ 'Name' ], rows: [ { Name: 'Ada' }, { Name: 'Grace' } ], sortable: true };
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef }
      ]
    });
    const fixture = TestBed.createComponent(CsvPreviewDialogComponent);
    fixture.detectChanges();

    fixture.componentInstance.table.dataSource.sort.sort({ id: 'Name', start: 'desc', disableClear: false });
    fixture.componentInstance.download();

    expect(fixture.nativeElement.textContent.replace(/\s+/g, ' ')).toContain('2 rows × 1 column');
    expect(dialogRef.close).toHaveBeenCalledWith([ { Name: 'Grace' }, { Name: 'Ada' } ]);
  });
});
