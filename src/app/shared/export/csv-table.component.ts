import { Component, Input, OnChanges, ViewChild } from '@angular/core';
import {
  MatTable, MatTableDataSource, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import { MatPaginator } from '@angular/material/paginator';

@Component({
  selector: 'planet-csv-table',
  templateUrl: './csv-table.component.html',
  styleUrls: [ './csv-table.component.scss' ],
  imports: [
    MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell, MatHeaderRowDef, MatHeaderRow,
    MatRowDef, MatRow, MatNoDataRow, MatSort, MatSortHeader, MatPaginator
  ]
})
export class CsvTableComponent implements OnChanges {

  @Input() columns: string[] = [];
  @Input() rows: Array<Record<string, any>> = [];
  @Input() sortable = true;
  dataSource = new MatTableDataSource<Record<string, any>>();
  @ViewChild(MatSort, { static: true }) set sort(sort: MatSort) {
    this.dataSource.sort = sort;
  }
  @ViewChild(MatPaginator, { static: true }) set paginator(paginator: MatPaginator) {
    this.dataSource.paginator = paginator;
  }

  constructor() {
    this.dataSource.sortingDataAccessor = (row, column) => {
      const value = `${row[column] ?? ''}`;
      const trimmedValue = value.trim();
      return trimmedValue !== '' && !isNaN(+trimmedValue) ? +trimmedValue : value.toLowerCase();
    };
  }

  ngOnChanges() {
    this.dataSource.data = this.rows;
  }

  sortedRows() {
    return this.dataSource.sortData(this.dataSource.filteredData.slice(), this.dataSource.sort);
  }

}
