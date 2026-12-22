import { Inject, Injectable, LOCALE_ID } from '@angular/core';
import { formatDate as formatLocaleDate } from '@angular/common';
import { ExportToCsv } from 'export-to-csv/build';
import { Observable, forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';
import { MatDialog } from '@angular/material/dialog';

import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { CouchService } from '@shared/database/couchdb.service';
import { couchAttachmentPath, formatDate } from '@shared/utils';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { createGenderCounts, reportGenderOptions, ReportGenderValue } from '@shared/demographics/gender.constants';

import { ReportsService } from '../../manager-dashboard/reports/reports.service';
import { monthDataLabels, voicesCreatedLabel } from '../../manager-dashboard/reports/reports.utils';
import { CsvPreviewDialogComponent, CsvPreviewDialogData } from './csv-preview-dialog.component';

export const CSV_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
export const CSV_PREVIEW_MAX_ROWS = 5000;

const formulaPrefix = /^[=+\-@\t\r]/;
const neutralizeFormula = (value: any) =>
  typeof value === 'string' && formulaPrefix.test(value) && isNaN(Number(value)) ? `'${value}` : value;
const quotedCell = (text: string) => `"${neutralizeFormula(text).replace(/"/g, '""')}"`;

export interface CsvPreview {
  columns: string[];
  rows: Array<Record<string, string>>;
  truncated: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class CsvService {

  default = {
    showLabels: true,
    useKeysAsHeaders: true
  };

  constructor(
    private couchService: CouchService,
    private reportsService: ReportsService,
    private planetMessageService: PlanetMessageService,
    private markdownRenderer: MarkdownRenderService,
    private dialog: MatDialog,
    @Inject(LOCALE_ID) private localeId: string
  ) {}

  private generate(data, options?, sortable = true) {
    if (data.length === 0) {
      return;
    }
    const csvOptions = { ...this.default, ...options };
    const columns = [ ...new Set<string>(data.flatMap(row => Object.keys(row))) ];
    const previewData: CsvPreviewDialogData = { title: csvOptions.title, columns, rows: data, sortable };
    this.dialog.open(CsvPreviewDialogComponent, { data: previewData, width: '90vw', maxWidth: '90vw' })
      .afterClosed().subscribe(rows => {
        if (rows) {
          this.download(rows, columns, csvOptions);
        }
      });
  }

  private download(data: any[], columns: string[], csvOptions) {
    const title = csvOptions.title?.split(/\r?\n/).map(quotedCell).join('\r\n');
    const rows = data.map(row => Object.fromEntries(
      columns.map(column => [ quotedCell(column), neutralizeFormula(row[column] ?? '') ])
    ));
    new ExportToCsv({ ...csvOptions, title }).generateCsv(rows);
  }

  private reportOptions(title: string) {
    const reportDate = formatLocaleDate(new Date(), 'mediumDate', this.localeId);
    return { title, filename: $localize`Report of ${title} on ${reportDate}`, showTitle: true };
  }

  downloadTable({ rows, columns, title }: { rows: Array<Record<string, any>>, columns: string[], title: string }) {
    this.download(rows, columns, { ...this.default, ...this.reportOptions(title) });
  }

  exportCSV(
    { data, title, markdown = true, sortable = true }: { data: any[], title: string, markdown?: boolean, sortable?: boolean }
  ) {
    const options = this.reportOptions(title);
    const formattedData = data.map(
      ({ _id, _rev, resourceId, type, createdOn, parentCode, data: d, hasInfo, ...dataToDisplay }) => (
        Object.entries(dataToDisplay).reduce(
          (object, [ key, value ]: [ string, any ]) => ({
            ...object,
            [markdown ? this.markdownRenderer.toPlainText(key) : key]: this.formatValue(key, value, markdown)
          }),
          {}
        )
      )
    );
    if (formattedData.length === 0) {
      this.planetMessageService.showAlert($localize`There was no data during that period to export`);
      return;
    }
    this.generate(formattedData, options, sortable);
  }

  exportMyPlanet(
    children: any[],
    planetName: string | undefined,
    mapFn: (children: any[], planetName?: string) => any[],
    title: string
  ): void {
    const csvData = planetName ?
      mapFn(children, planetName) :
      children.flatMap((planet: any) => mapFn(planet.children, planet.name));
    this.exportCSV({ data: csvData, title });
  }

  exportSummaryCSV(
    logins: any[], resourceViews: any[], courseViews: any[], stepCompletions: any[],
    chatActivities: any[], voicesActivities: any[], users: any[], planetName: string, startDate: Date, endDate: Date, isChildPlanet: boolean
  ) {
    const options = {
      title: $localize`Summary report for ${planetName}\n${formatDate(startDate)} - ${formatDate(endDate)}`,
      filename: $localize`Report of ${planetName} on ${formatLocaleDate(new Date(), 'mediumDate', this.localeId)}`,
      showTitle: true,
      showLabels: true,
      useKeysAsHeaders: true
    };
    const groupedLogins = this.reportsService.groupLoginActivities(logins, users).byMonth;
    const groupedResourceViews = this.reportsService.groupDocVisits(resourceViews, 'resourceId', users).byMonth;
    const groupedCourseViews = this.reportsService.groupDocVisits(courseViews, 'courseId', users).byMonth;
    const groupedStepCompletions = this.reportsService.groupStepCompletion(stepCompletions, users).byMonth;
    const groupedChatData = this.reportsService.groupChatUsage(chatActivities, users).byMonth;
    const groupedVoicesData = this.reportsService.groupVoicesCreated(voicesActivities, users).byMonth;
    const formattedData = this.buildSummaryTable([
      { title: $localize`Unique Member Visits`, data: groupedLogins, countUnique: true },
      { title: $localize`Total Member Visits`, data: groupedLogins, countUnique: false },
      { title: $localize`Resource Views`, data: groupedResourceViews, countUnique: false },
      { title: $localize`Course Views`, data: groupedCourseViews, countUnique: false },
      { title: $localize`Steps Completed`, data: groupedStepCompletions, countUnique: false },
      ...(isChildPlanet ? [] : [ { title: $localize`Chats Created`, data: groupedChatData, countUnique: false } ]),
      { title: voicesCreatedLabel(isChildPlanet), data: groupedVoicesData, countUnique: false }
    ]);
    this.generate(formattedData, options, false);
  }

  private getMonthlyData(month: string, data: any[], countUnique: boolean): number {
    const monthData = data.filter(item => item.date === month);
    if (countUnique && monthData.length > 0) {
      const uniqueUsers = new Set();
      monthData.forEach(item => {
        if (item.unique && item.unique.length) {
          item.unique.forEach(user => uniqueUsers.add(user));
        }
      });
      return uniqueUsers.size;
    }
    return monthData.reduce((total, item) => total + (item.count || 0), 0);
  }

  private buildSummaryTable(sections: Array<{ title: string, data: any[], countUnique: boolean }>): any[] {
    const allMonths = new Set<string>();
    sections.forEach(section => {
      section.data.forEach(item => allMonths.add(item.date));
    });
    const sortedMonths = Array.from(allMonths).sort();
    const monthLabels = sortedMonths.map(month => monthDataLabels(month, this.localeId));
    const formattedData = [];

    sections.forEach(section => {
      this.processSection(formattedData, section.title, section.data, section.countUnique, sortedMonths, monthLabels);
    });

    return formattedData;
  }

  private processSection(
    formattedData: any[], title: string, groupedData: any[], countUnique: boolean, sortedMonths: string[], monthLabels: string[]
  ): void {
    const pushRow = (
      section: string, month: string, all: number | string, genderCounts: Partial<Record<ReportGenderValue, number>> = {}
    ) => {
      const row: Record<string, string | number> = {
        [$localize`Section`]: section,
        [$localize`Month`]: month,
        [$localize`All`]: all
      };
      reportGenderOptions.forEach((genderOption) => {
        row[genderOption.label] = genderCounts[genderOption.value] ?? '';
      });
      formattedData.push(row);
    };

    const totalGenderCounts = createGenderCounts();
    pushRow(title, '', '');
    let totalAll = 0;

    sortedMonths.forEach((month, i) => {
      const monthLabel = monthLabels[i];
      const all = this.getMonthlyData(month, groupedData, countUnique);
      const monthGenderCounts = reportGenderOptions.reduce((counts, genderOption) => {
        counts[genderOption.value] = this.getMonthlyData(
          month,
          groupedData.filter(item => item.gender === genderOption.value),
          countUnique
        );
        totalGenderCounts[genderOption.value] += counts[genderOption.value];
        return counts;
      }, {} as Record<ReportGenderValue, number>);

      totalAll += all;
      pushRow('', monthLabel, all, monthGenderCounts);
    });

    pushRow('', $localize`Total`, totalAll, totalGenderCounts);
  }

  formatValue(key: string, value: any, markdown = true) {
    const dateString = (date: number | undefined) => date ? new Date(date).toString() : '';
    return key === 'conditions' ?
      this.formatHealthConditions(value) :
      this.isDateKey(key) ?
        typeof value === 'string' ? value : dateString(value) :
        markdown ? this.markdownRenderer.toPlainText(value) : value;
  }

  isDateKey(key: string) {
    const dateKeys = [ 'loginTime', 'time', 'Date', 'logoutTime', 'date', 'Start Date', 'End Date', 'Created Date', 'Updated Date' ];
    return dateKeys.indexOf(key) > -1;
  }

  formatHealthConditions(conditions: any) {
    return Object.entries(conditions).filter(([ key, value ]) => value === true).map(([ key, value ]) => key).join(', ');
  }

  loadCsvAttachment(docId: string, attachmentId: string, domain?: string): Observable<CsvPreview> {
    return forkJoin([
      this.couchService.get(
        `resources/${couchAttachmentPath(docId, attachmentId)}`,
        { responseType: 'text', domain }
      ),
      import('papaparse')
    ]).pipe(
      map(([ csvText, papa ]) => this.parseCsv(papa, csvText))
    );
  }

  private parseCsv(papa: typeof import('papaparse'), csvText: string): CsvPreview {
    const data: string[][] = [];
    let headerIndex = 0;
    let wideHeaderFound = false;
    let truncated = false;
    papa.parse<string[]>(csvText, {
      skipEmptyLines: true,
      step: ({ data: row }, parser) => {
        data.push(row);
        if (!wideHeaderFound && row.length > 1) {
          headerIndex = data.length - 1;
          wideHeaderFound = true;
        }
        if (data.length > headerIndex + 1 + CSV_PREVIEW_MAX_ROWS) {
          truncated = true;
          parser.abort();
        }
      }
    });
    if (data.length === 0) {
      return { columns: [], rows: [], truncated: false };
    }
    const previewData = data.slice(0, headerIndex + 1 + CSV_PREVIEW_MAX_ROWS);
    const widestRowLength = previewData.reduce((max, row) => Math.max(max, row.length), 0);
    const headerRow = Array.from({ length: widestRowLength }, (_, index) => data[headerIndex][index] ?? '');
    const columns = this.uniqueColumnNames(headerRow);
    const rows = previewData.slice(headerIndex + 1).map(row =>
      Object.fromEntries(columns.map((column, index) => [ column, row[index] ?? '' ]))
    );
    return { columns, rows, truncated };
  }

  private uniqueColumnNames(headerRow: string[]): string[] {
    const nameCounts = new Map<string, number>();
    const usedNames = new Set<string>();
    return headerRow.map((header, index) => {
      const name = (header || '').trim() || $localize`Column ${index + 1}`;
      let count = (nameCounts.get(name) || 0) + 1;
      let columnName = count > 1 ? `${name} (${count})` : name;
      while (usedNames.has(columnName)) {
        count++;
        columnName = `${name} (${count})`;
      }
      nameCounts.set(name, count);
      usedNames.add(columnName);
      return columnName;
    });
  }

}
