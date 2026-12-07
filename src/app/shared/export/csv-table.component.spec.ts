import { TestBed } from '@angular/core/testing';

import { CsvTableComponent } from './csv-table.component';

describe('CsvTableComponent', () => {
  const rows = [ { Name: 'Grace', Score: '9' }, { Name: 'ada', Score: '10' }, { Name: 'Linus', Score: '' } ];

  const createTable = () => {
    const fixture = TestBed.createComponent(CsvTableComponent);
    fixture.componentRef.setInput('columns', [ 'Name', 'Score' ]);
    fixture.componentRef.setInput('rows', rows);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  it('gives every row in the order it was given while unsorted', () => {
    expect(createTable().sortedRows()).toEqual(rows);
  });

  it('gives every row in the current sort order, numbers by value and text without case', () => {
    const table = createTable();
    const sort = table.dataSource.sort;

    sort.sort({ id: 'Score', start: 'desc', disableClear: false });
    expect(table.sortedRows().map(row => row.Name)).toEqual([ 'ada', 'Grace', 'Linus' ]);

    sort.sort({ id: 'Name', start: 'desc', disableClear: false });
    expect(table.sortedRows().map(row => row.Name)).toEqual([ 'Linus', 'Grace', 'ada' ]);
  });
});
