import { Component, Input, OnChanges, ViewChild } from '@angular/core';

import { CsvTableComponent } from '@shared/export/csv-table.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { SubmissionsService } from './submissions.service';

@Component({
  selector: 'planet-submissions-data',
  template: `
    @if (!survey) {
      <planet-loading-spinner text="Loading data..." i18n-text></planet-loading-spinner>
    } @else {
      <planet-csv-table [columns]="columns" [rows]="rows"></planet-csv-table>
    }
  `,
  styles: [ `
    :host { display: flex; flex-direction: column; min-height: 0; }
    planet-csv-table { flex: 1; }
  ` ],
  imports: [ CsvTableComponent, PlanetLoadingSpinnerComponent ]
})
export class SubmissionsDataComponent implements OnChanges {

  @Input() survey: any;
  @Input() submissions: any[] = [];
  @Input() teamNames = new Map<string, string>();
  @ViewChild(CsvTableComponent) table: CsvTableComponent;
  columns: string[] = [];
  rows: Array<Record<string, any>> = [];

  constructor(private submissionsService: SubmissionsService) {}

  ngOnChanges() {
    if (this.survey) {
      const table = this.submissionsService.surveyTable(this.survey, this.submissions, this.teamNames);
      this.columns = table.columns;
      this.rows = table.rows;
    }
  }

}
