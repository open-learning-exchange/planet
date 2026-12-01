import { Component, OnInit, ViewChild, AfterViewInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { SelectionModel } from '@angular/cdk/collections';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil, finalize } from 'rxjs/operators';
import { MatIconButton, MatMiniFabButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { NgClass, TitleCasePipe, DatePipe } from '@angular/common';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { filterSpecificFieldsHybrid } from '@shared/tables/table.helpers';
import { PaginatedSelection } from '@shared/tables/paginated-selection.helpers';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { findByIdInArray } from '@shared/utils';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { ListActionsComponent } from '@shared/tables/list-actions.component';
import { ListToolbarComponent } from '@shared/tables/list-toolbar.component';

import { MeetupService } from './meetups.service';
import { FeedbackDirective } from '../feedback/feedback.directive';

@Component({
  templateUrl: './meetups.component.html',
  styles: [`
    .mat-mdc-row {
      border-bottom-width: 1px;
      border-bottom-style: solid;
      border-bottom-color: rgba(0, 0, 0, 0.12);
    }

    .mat-mdc-cell {
      border: none;
    }
    /* Column Widths */
    .mat-column-select {
      max-width: 44px;
    }
    .mat-column-info {
      max-width: 500px;
      align-self: flex-start;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ListActionsComponent,
    ListToolbarComponent,
    MatIconButton,
    MatIcon,
    MatFormField,
    MatLabel,
    MatInput,
    MatMiniFabButton,
    RouterLink,
    MatButton,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatCheckbox,
    MatCellDef,
    MatCell,
    MatSortHeader,
    PlanetMarkdownComponent,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    FeedbackDirective,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    NgClass,
    MatNoDataRow,
    MatPaginator,
    TitleCasePipe,
    DatePipe
  ]
})
export class MeetupsComponent implements OnInit, AfterViewInit, OnDestroy {

  meetups = new MatTableDataSource();
  message = '';
  selection = new SelectionModel(true, []);
  pageSelection = new PaginatedSelection(this.selection);
  onDestroy$ = new Subject<void>();
  private isLoading = true;
  @ViewChild(MatPaginator) paginator: MatPaginator;
  @ViewChild(MatSort) sort: MatSort;
  parent = this.route.snapshot.data.parent;
  displayedColumns = this.parent ? [ 'title' ] : [ 'select', 'title', 'info' ];
  getOpts = this.parent ? { domain: this.stateService.configuration.parentDomain } : {};
  pageEvent: PageEvent;
  currentUser = this.userService.get();
  selectedNotJoined = 0;
  selectedJoined = 0;
  isAuthorized = false;
  dateNow: any;

  constructor(
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private router: Router,
    private route: ActivatedRoute,
    private userService: UserService,
    private meetupService: MeetupService,
    private stateService: StateService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.dialogsLoadingService.start();
    this.couchService.currentTime().subscribe((date) => this.dateNow = date);
  }

  ngOnInit() {
    this.meetupService.meetupUpdated$.pipe(takeUntil(this.onDestroy$)).subscribe((meetups) => {
      // Sort in descending createdDate order, so the new meetup can be shown on the top
      meetups.sort((a, b) => b.createdDate - a.createdDate);
      this.meetups.data = meetups;
      this.stopLoading();
    });
    this.meetupService.updateMeetups({ opts: this.getOpts });
    this.meetups.filterPredicate = filterSpecificFieldsHybrid([ 'title', 'description' ]);
    this.meetups.sortingDataAccessor = (item, property) => item[property].toLowerCase();
    this.selection.changed.subscribe(({ source }) => {
      this.countSelectedShelf(source.selected);
    });
    this.couchService.checkAuthorization('meetups').subscribe((isAuthorized) => this.isAuthorized = isAuthorized);
    this.pageSelection.connect(this.meetups, this.onDestroy$);
  }

  ngAfterViewInit() {
    this.meetups.paginator = this.paginator;
    this.meetups.sort = this.sort;
  }

  canEditMeetup(meetup: any): boolean {
    return this.meetupService.canEditMeetup(meetup, { readOnly: this.parent });
  }

  applyFilter(filterValue: string) {
    this.meetups.filter = filterValue;
    this.pageSelection.removeFiltered();
  }

  ngOnDestroy() {
    this.stopLoading();
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  // The listener emits on every update, so only the first emission ends the constructor's start()
  private stopLoading() {
    if (this.isLoading) {
      this.isLoading = false;
      this.dialogsLoadingService.stop();
    }
  }

  deleteCallback() {
    return (deletedMeetups) => {
      deletedMeetups.forEach(deletedMeetup => this.selection.deselect(deletedMeetup.id));
      // It's safer to remove the item from the array based on its id than to splice based on the index
      this.meetups.data = this.meetups.data.filter(
        (meetup: any) => deletedMeetups.findIndex(deletedMeetup => deletedMeetup.id === meetup._id) === -1
      );
    };
  }

  deleteClick(meetup) {
    this.meetupService.openDeleteDialog(meetup, this.deleteCallback(), { readOnly: this.parent });
  }

  deleteSelected() {
    const meetups = this.selection.selected.map((meetupId) => {
      const meetup: any = this.meetups.data.find((m: any) => m._id === meetupId);
      return { ...meetup, _deleted: true };
    });
    this.meetupService.openDeleteDialog(meetups, this.deleteCallback(), { readOnly: this.parent });
  }

  goBack() {
    if (this.parent) {
      this.router.navigate([ '/manager' ]);
    } else {
      this.router.navigate([ '/' ]);
    }
  }

  upcomingMeetups(ids: any) {
    return ids.filter(id => {
      const meetup = findByIdInArray(this.meetups.data, id);
      return (meetup.endDate || meetup.startDate) > this.dateNow;
    });
  }

  meetupsToggle(meetupIds, type) {
    const ids = type !== 'remove' ? this.upcomingMeetups(meetupIds) : meetupIds;
    this.dialogsLoadingService.start();
    this.meetupService.attendMeetups(ids, type).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.countSelectedShelf(this.selection.selected);
    }, () => this.planetMessageService.showAlert(
      type === 'remove' ? $localize`There was a problem leaving these meetups` : $localize`There was a problem joining these meetups`
    ));
  }

  attendMeetup(meetup) {
    const meetupDate = (meetup.endDate || meetup.startDate);
    if ((meetupDate < this.dateNow && meetup.participate) || (meetupDate > this.dateNow)) {
      this.dialogsLoadingService.start();
      this.meetupService.attendMeetup(meetup._id, meetup.participate).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe((res) => {
        const msg = res.participate ? $localize`left` : $localize`joined`;
        meetup.participate = !res.participate;
        this.countSelectedShelf(this.selection.selected);
        this.planetMessageService.showMessage($localize`You have ${msg} meetup.`);
      }, () => this.planetMessageService.showAlert(
        meetup.participate ? $localize`There was a problem leaving this meetup` : $localize`There was a problem joining this meetup`
      ));
    } else {
      this.planetMessageService.showMessage($localize`You cannot join an old meetup.`);
    }
  }

  countSelectedShelf(selected: any) {
    const inShelf = this.userService.countInShelf(selected, 'meetupIds').inShelf;
    const notInShelf = this.userService.countInShelf(this.upcomingMeetups(selected), 'meetupIds').notInShelf;
    this.selectedNotJoined = notInShelf;
    this.selectedJoined = inShelf;
  }
}
