import { AppSourceFilter, isFromAppSource } from '@shared/android/app-source';

import { filterByDate, isSelectedMember } from '../reports.utils';

export interface ReportDetailFilter {
  app: AppSourceFilter;
  members: any;
  startDate?: Date;
  endDate?: Date;
}

export class ReportsDetailData {

  #data: any[] = [];
  #filter: ReportDetailFilter;
  get data() {
    return this.#data;
  }
  set data(newData: any[]) {
    this.#data = newData;
    this.filteredData = newData;
    if (this.#filter) {
      this.filter(this.#filter);
    }
  }
  filteredData: any[] = [];
  dateField: string;

  constructor(
    dateField: string
  ) {
    this.dateField = dateField;
  }

  filter(filter: ReportDetailFilter) {
    this.#filter = filter;
    const { app, members, startDate, endDate } = filter;
    const isCorrectApp = item => isFromAppSource(item, app);
    this.filteredData = filterByDate(
      this.data,
      this.dateField,
      {
        startDate: startDate || new Date(0),
        endDate,
        additionalFilterFunction: (item) => isCorrectApp(item) && isSelectedMember(item, members)
      }
    );
  }

}
