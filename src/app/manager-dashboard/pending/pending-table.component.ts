import { Component, OnChanges, AfterViewInit, ViewChild, Input, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';
import { MatPaginator } from '@angular/material/paginator';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow
} from '@angular/material/table';
import { DatePipe } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { finalize } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';

@Component({
  selector: 'planet-pending-table',
  templateUrl: './pending-table.component.html',
  styles: [`
    .mat-column-date {
      max-width: 150px;
    }
    .mat-column-actions {
      max-width: 100px;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatTable,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatCellDef,
    MatCell,
    MatIcon,
    MatButton,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatPaginator,
    DatePipe
  ]
})
export class PendingTableComponent implements OnChanges, AfterViewInit {

  @Input() data = [];
  @Output() requestUpdate = new EventEmitter<void>();
  items = new MatTableDataSource();
  displayedColumns = [ 'item', 'date', 'actions' ];

  @ViewChild(MatPaginator) paginator: MatPaginator;

  constructor(
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  ngOnChanges() {
    this.items.data = this.data;
  }

  ngAfterViewInit() {
    this.items.paginator = this.paginator;
  }

  deleteItem(item) {
    const { _id: id, _rev: rev } = item;
    this.dialogsLoadingService.start();
    this.couchService.delete(`send_items/${id}?rev=${rev}`).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(
      () => this.requestUpdate.emit(),
      () => this.planetMessageService.showAlert($localize`There was a problem deleting item`)
    );
  }
}
