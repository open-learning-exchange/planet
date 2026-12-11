import { Component, Inject, Input, LOCALE_ID, OnChanges, OnDestroy, EventEmitter, Output, ViewChild } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef,
  MatCell, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow
} from '@angular/material/table';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import { finalize, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import { NgClass, CurrencyPipe, DatePipe, formatDate } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatFormField, MatLabel, MatSuffix, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatDatepickerInput, MatDatepickerToggle, MatDatepicker } from '@angular/material/datepicker';
import { FormsModule } from '@angular/forms';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatIcon } from '@angular/material/icon';
import { forkJoin, Observable, of, Subject } from 'rxjs';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import type { ChartDataset } from 'chart.js';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { StateService } from '@shared/state.service';
import { CsvService } from '@shared/export/csv.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { AttachmentInputState } from '@shared/forms/file-upload.component';
import { PlanetChartComponent } from '@shared/charts/planet-chart.component';
import { styleVariables } from '@shared/utils';

import { TeamsService, TransactionDoc } from './teams.service';
import { CustomValidators } from '../validators/custom-validators';
import { endOfDay, fullLabel } from '../manager-dashboard/reports/reports.utils';
import { TeamsAttachmentsService } from './teams-attachments.service';
import { PdfImageSection, TeamsTablePdfExportService } from './teams-table-pdf-export.service';
import { financeChartOptions } from './teams.utils';

interface TransactionForm {
  [key: string]: any;
  amount: number | string;
  date: Date | number;
  description: string;
  receiptImages?: AttachmentInputState;
  type: 'credit' | 'debit';
}

@Component({
  selector: 'planet-teams-view-finances',
  styleUrls: ['./teams-view-finances.scss'],
  templateUrl: './teams-view-finances.component.html',
  imports: [
    MatButton,
    MatFormField,
    MatLabel,
    MatInput,
    MatDatepickerInput,
    FormsModule,
    MatDatepickerToggle,
    MatSuffix,
    MatDatepicker,
    MatError,
    MatCard,
    MatCardContent,
    MatIcon,
    MatTable,
    MatSort,
    MatSortHeader,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatCellDef,
    MatCell,
    NgClass,
    MatIconButton,
    MatTooltip,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    PlanetLoadingSpinnerComponent,
    PlanetChartComponent,
    CurrencyPipe,
    DatePipe
  ]
})
export class TeamsViewFinancesComponent implements OnChanges, OnDestroy {

  @Input() finances: any[] = [];
  @Input() team: any = {};
  @Input() getMembers;
  @Input() editable = true;
  @Input() isLoading = false;
  @Output() financesChanged = new EventEmitter<void>();
  @ViewChild(MatSort) set sort(sort: MatSort | undefined) {
    this.table.sort = sort ?? null;
  }
  allTransactions: any[] = [];
  table = new MatTableDataSource<any>();
  displayedColumns = [ 'date', 'description', 'credit', 'debit', 'balance' ];
  deleteDialog: any;
  startDate: Date;
  endDate: Date;
  emptyTable = true;
  curCode = this.stateService.configuration.currency || {};
  configuration: any = {};
  planetName: any;
  totals = { credit: 0, debit: 0, balance: 0 };
  showCharts = false;
  balanceChart: { labels: string[], datasets: ChartDataset[] };
  monthlyChart: { labels: string[], datasets: ChartDataset[] };
  chartOptions = financeChartOptions(this.localeId, this.curCode);
  private onDestroy$ = new Subject<void>();

  constructor(
    private csvService: CsvService,
    private couchService: CouchService,
    private dialog: MatDialog,
    private dialogsFormService: DialogsFormService,
    private dialogsLoadingService: DialogsLoadingService,
    private planetMessageService: PlanetMessageService,
    private teamsTablePdfExportService: TeamsTablePdfExportService,
    private stateService: StateService,
    private teamsService: TeamsService,
    private teamsAttachmentsService: TeamsAttachmentsService,
    @Inject(LOCALE_ID) private localeId: string,
    private dialogGuard: DialogGuardService
  ) {
    const sortValue = this.table.sortingDataAccessor;
    // Same-day transactions tie on date, so sort them in the order the running balance was summed
    this.table.sortingDataAccessor = (row, column) => column === 'date' ? row.position : sortValue(row, column);
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  ngOnChanges() {
    this.setDisplayedColumns();
    if (!this.isLoading && this.finances) {
      this.allTransactions = this.setTransactionsTable(this.finances);
      this.applyDateFilter();
    }
  }

  get stats() {
    const { credit, debit, balance } = this.totals;
    const negative = balance < 0;
    return [
      { label: $localize`Total Credits`, icon: 'trending_up', tone: 'credit', value: credit },
      { label: $localize`Total Debits`, icon: 'trending_down', tone: 'debit', value: debit },
      {
        label: $localize`Balance (Net change)`, icon: 'account_balance_wallet',
        tone: negative ? 'warn' : 'net', value: balance, alert: negative
      }
    ];
  }

  setDisplayedColumns() {
    const dateOrder = (this.table.sort?.active ?? 'date') === 'date';
    this.displayedColumns = [
      'date', 'description', 'credit', 'debit', ...(dateOrder ? [ 'balance' ] : []), ...(this.editable ? [ 'action' ] : [])
    ];
  }

  private setTransactionsTable(transactions: any[]): any[] {
    return transactions.filter(transaction => transaction.status !== 'archived')
      // Overwrite values for credit and debit from early document versions on database
      .map(transaction => ({
        ...transaction,
        credit: 0,
        debit: 0,
        receiptImages: this.teamsAttachmentsService.receiptAttachments(transaction),
        [transaction.type]: transaction.amount
      }))
      .sort((a, b) => a.date - b.date).reduce(this.combineTransactionData, []).reverse();
  }

  transactionFilter() {
    this.applyDateFilter();
  }

  private combineTransactionData(newArray: any[], transaction: any, index: number) {
    const previousBalance = index !== 0 ? newArray[index - 1].balance : 0;
    return [
      ...newArray,
      { ...transaction, position: index, balance: previousBalance + (transaction.credit || 0) - (transaction.debit || 0) }
    ];
  }


  openEditTransactionDialog(transaction: any = {}) {
    this.dialogGuard.open('team-transaction', () => this.couchService.currentTime().pipe(map((time: number) =>
      this.dialogsFormService.openDialogsForm(
        transaction._id ? $localize`Edit Transaction` : $localize`Add Transaction`,
        [
          {
            name: 'type', placeholder: $localize`Type`, type: 'selectbox',
            options: [ { value: 'credit', name: $localize`Credit` }, { value: 'debit', name: $localize`Debit` } ], required: true
          },
          { name: 'description', placeholder: $localize`Note`, type: 'textbox', required: true },
          { name: 'amount', placeholder: $localize`Amount`, type: 'textbox', inputType: 'number', required: true, step: '0.01' },
          { name: 'date', placeholder: $localize`Date`, type: 'date', required: true },
          {
            name: 'receiptImages',
            placeholder: $localize`Attached Images`,
            type: 'file-upload',
            fileUpload: {
              accept: this.teamsAttachmentsService.receiptImageAccept,
              existingAttachments: this.teamsAttachmentsService.receiptAttachments(transaction),
              hint: this.teamsAttachmentsService.receiptImageHint,
              imagePreview: true,
              maxFiles: this.teamsAttachmentsService.maxReceiptImages,
              multiple: true,
              typePills: this.teamsAttachmentsService.receiptImagePills
            }
          }
        ],
        {
          type: [ transaction.type || 'credit', CustomValidators.required ],
          description: [ transaction.description || '', CustomValidators.required ],
          amount: [ transaction.amount || '', [ CustomValidators.nonNegativeNumberValidator ] ],
          date: [ transaction.date ? new Date(new Date(transaction.date).setHours(0, 0, 0)) : new Date(time), CustomValidators.required ],
          receiptImages: [ this.teamsAttachmentsService.attachmentStateForDoc(transaction) ]
        },
        {
          onSubmit: (newTransaction: TransactionForm, _form, dialogRef) => this.submitTransaction(newTransaction, transaction).subscribe({
            next: (result: any) => {
              this.planetMessageService.showMessage(transaction._id ? $localize`Transaction Updated` : $localize`Transaction Added`);
              if (result?.skippedAttachments?.length) {
                this.planetMessageService.showAlert($localize`Transaction saved, but some attached images could not be included.`);
              }
              dialogRef.close();
            },
            error: () => {
              this.dialogsLoadingService.stop();
              this.dialogsFormService.showErrorMessage(dialogRef, $localize`There was a problem saving the transaction.`);
            }
          })
        }
      )
    ))).pipe(takeUntil(this.onDestroy$)).subscribe();
  }

  submitTransaction(newTransaction: TransactionForm, oldTransaction: any) {
    const { _id: teamId, teamType, teamPlanetCode } = this.team;
    const { receiptImages, ...transactionFields } = newTransaction;
    const oldTransactionFields = this.transactionDocFields(oldTransaction);
    const newTransactionFields = this.transactionDocFields(transactionFields);
    const amount = +(transactionFields.amount);
    const date = new Date(transactionFields.date).getTime();
    const transaction: TransactionDoc = {
      ...oldTransactionFields,
      ...newTransactionFields,
      date,
      amount,
      docType: 'transaction',
      teamId,
      teamType,
      teamPlanetCode
    };
    const transaction$: Observable<{ doc: TransactionDoc, skipped: string[] }> = receiptImages ?
      this.teamsAttachmentsService.withReceiptImages(
        { ...transaction, _attachments: this.teamsAttachmentsService.retainSelectedAttachments(oldTransaction, receiptImages) },
        receiptImages
      ) :
      of({ doc: transaction, skipped: [] });
    return transaction$.pipe(
      switchMap(({ doc, skipped }) => this.teamsService.updateTransaction(doc).pipe(map(() => ({ skippedAttachments: skipped })))),
      tap(() => {
        this.financesChanged.emit();
        this.dialogsLoadingService.stop();
      })
    );
  }

  openArchiveTransactionDialog(transaction) {
    this.deleteDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: this.archiveTransaction(transaction),
        changeType: 'delete',
        type: 'transaction',
        displayName: transaction.description
      }
    });
  }

  archiveTransaction(transaction) {
    const { receiptImages, ...transactionDoc } = transaction;
    return {
      request: this.submitTransaction({ ...transactionDoc, status: 'archived' }, {}),
      onNext: () => {
        this.deleteDialog.close();
        this.planetMessageService.showMessage($localize`You have deleted a transaction.`);
      },
      onError: () => this.planetMessageService.showAlert($localize`There was a problem deleting this transaction.`)
    };
  }

  private transactionDocFields(transaction: any = {}): TransactionDoc {
    const { receiptImages, credit, debit, balance, position, ...docFields } = transaction;
    return docFields;
  }

  get defaultSort() {
    const sort = this.table.sort;
    return !sort || (sort.active === 'date' && sort.direction === 'desc');
  }

  clearFilters() {
    this.startDate = undefined;
    this.endDate = undefined;
    if (!this.defaultSort) {
      this.table.sort.sort({ id: 'date', start: 'desc', disableClear: true });
    }
    this.applyDateFilter();
  }

  private updateTotals() {
    const rows = this.table.data || [];
    const credit = rows.reduce((sum, r) => sum + (r.credit || 0), 0);
    const debit = rows.reduce((sum, r) => sum + (r.debit || 0), 0);
    const balance = credit - debit;
    this.totals = { credit, debit, balance };
    this.emptyTable = rows.length === 0;
  }

  private applyDateFilter() {
    const fromDate = this.startDate ? this.startDate.getTime() : -Infinity;
    const toDate = this.endDate ? endOfDay(this.endDate).getTime() : Infinity;
    this.table.data = this.allTransactions.filter(transaction => transaction.date >= fromDate && transaction.date <= toDate);
    this.updateTotals();
    this.setCharts();
  }

  private setCharts() {
    // Reversing keeps same-day rows in the order the balance was summed, which re-sorting by date would not
    const oldestFirst = [ ...this.table.data ].reverse();
    this.balanceChart = {
      labels: oldestFirst.map(transaction => formatDate(transaction.date, 'mediumDate', this.localeId)),
      datasets: [ {
        label: $localize`Balance`,
        data: oldestFirst.map(transaction => transaction.balance),
        borderColor: styleVariables.primary,
        backgroundColor: styleVariables.primary
      } ]
    };
    const months = new Map<string, { credit: number, debit: number }>();
    oldestFirst.forEach(({ date, credit, debit }) => {
      const month = formatDate(date, 'MMM y', this.localeId);
      const totals = months.get(month) || { credit: 0, debit: 0 };
      months.set(month, { credit: totals.credit + credit, debit: totals.debit + debit });
    });
    const monthTotals = [ ...months.values() ];
    this.monthlyChart = {
      labels: [ ...months.keys() ],
      datasets: [
        { label: $localize`Credit`, data: monthTotals.map(month => month.credit), backgroundColor: styleVariables.planetGreen },
        { label: $localize`Debit`, data: monthTotals.map(month => month.debit), backgroundColor: styleVariables.warn }
      ]
    };
  }

  private get sortedData(): any[] {
    const rows = [ ...this.table.filteredData ];
    return this.table.sort ? this.table.sortData(rows, this.table.sort) : rows;
  }

  exportTableData() {
    const { data, title } = this.financeExportData(this.sortedData);
    // rows already follow the page's sort, and the running balance only reads right in date order
    this.csvService.exportCSV({ data, title, markdown: false, sortable: false });
  }

  exportTablePdf() {
    const sortedData = this.sortedData;
    const { data, title, titleName } = this.financeExportData(sortedData);
    this.dialogsLoadingService.start();
    this.receiptImageSections(sortedData)
      .pipe(finalize(() => this.dialogsLoadingService.stop()))
      .subscribe(imageSections => this.teamsTablePdfExportService.exportTable({
        data,
        title,
        subtitle: this.exportSubtitle(),
        currencyCode: this.curCode?.code,
        currencySymbol: this.curCode?.symbol,
        flexibleColumns: [ $localize`description` ],
        moneyColumns: [ $localize`credit`, $localize`debit`, $localize`balance` ],
        summary: [
          { label: $localize`Total Credits`, value: this.totals.credit, format: 'currency' },
          { label: $localize`Total Debits`, value: this.totals.debit, format: 'currency' },
          { label: $localize`Balance`, value: this.totals.balance, format: 'currency' }
        ],
        imageSections,
        filename: $localize`Financial Transactions for ${titleName}.pdf`
      }));
  }

  private financeExportData(sourceData: any[]) {
    const showBalance = this.displayedColumns.includes('balance');
    const data = sourceData.map(row => ({
      [$localize`date`]: fullLabel(row.date, this.localeId),
      [$localize`description`]: row.description,
      [$localize`credit`]: row.credit,
      [$localize`debit`]: row.debit,
      ...(showBalance ? { [$localize`balance`]: row.balance } : {})
    }));
    const planetName = this.stateService.configuration.name || $localize`Unnamed`;
    const entityLabel = this.stateService.configuration.planetType === 'nation' ? $localize`Nation` : $localize`Community`;
    const titleName = this.team.name || `${entityLabel} ${planetName}`;
    return {
      data,
      title: $localize`Financial Transactions for ${titleName}`,
      titleName
    };
  }

  private exportSubtitle() {
    if (!this.startDate && !this.endDate) {
      return '';
    }
    const start = this.startDate ? fullLabel(this.startDate.getTime(), this.localeId) : $localize`Beginning`;
    const end = this.endDate ? fullLabel(this.endDate.getTime(), this.localeId) : $localize`Today`;
    return $localize`Date range: ${start} - ${end}`;
  }

  private receiptImageSections(transactions: any[]) {
    const docsWithReceipts = transactions.filter(transaction => this.teamsAttachmentsService.receiptAttachments(transaction).length > 0);
    if (docsWithReceipts.length === 0) {
      return of([]);
    }
    return forkJoin(docsWithReceipts.map(transaction => this.teamsAttachmentsService.receiptAttachmentImages(transaction).pipe(
      map(images => ({
        title: $localize`Receipt images for ${fullLabel(transaction.date)} - ${transaction.description}`,
        images
      }))
    ))).pipe(map((sections: PdfImageSection[]) => sections.filter(section => section.images.length > 0)));
  }

}
