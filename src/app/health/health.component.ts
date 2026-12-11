import { Component, OnInit, ViewChild, ElementRef, AfterViewChecked, OnDestroy } from '@angular/core';
import { ActivatedRoute, Router, ParamMap, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef,
  MatCell, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow
} from '@angular/material/table';
import { map, takeUntil, switchMap } from 'rxjs/operators';
import { Observable, Subject, of } from 'rxjs';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass, DatePipe } from '@angular/common';
import { MatDivider } from '@angular/material/list';
import { MatTooltip } from '@angular/material/tooltip';

import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { LabelComponent } from '@shared/ui/label.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { FullNamePipe } from '@shared/text/full-name.pipe';
import { AvatarComponent, mayHaveAvatar } from '@shared/ui/avatar.component';

import { HealthService } from './health.service';
import { HealthEventDialogComponent } from './health-event-dialog.component';
import { conditionAndTreatmentFields, vitals } from './health.constants';
import { isVitalOutOfRange } from './health.utils';

@Component({
  templateUrl: './health.component.html',
  styleUrls: ['./health.scss'],
  imports: [
    MatToolbar,
    MatIconButton,
    MatIcon,
    MatAnchor,
    RouterLink,
    PlanetLoadingSpinnerComponent,
    MatDivider,
    PlanetMarkdownComponent,
    MatTable,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    NgClass,
    MatTooltip,
    MatCellDef,
    MatCell,
    LabelComponent,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    DatePipe,
    TruncateTextPipe,
    FullNamePipe,
    AvatarComponent
  ]
})
export class HealthComponent implements OnInit, AfterViewChecked, OnDestroy {

  @ViewChild('examsTable') examsTable: ElementRef;
  userDetail = this.userService.get();
  mayHaveAvatar = mayHaveAvatar;
  healthDetail: any = {};
  events: any[] = [];
  eventTable = new MatTableDataSource();
  displayedColumns: string[] = [];
  additionalInfo: any = {};
  outOfRange: Record<string, Record<string, boolean>> = {};
  initializeEvents = true;
  isWaitingForEvents = true;
  isOwnUser = true;
  isLoading = true;
  onDestroy$ = new Subject<void>();

  constructor(
    private userService: UserService,
    private healthService: HealthService,
    private router: Router,
    private route: ActivatedRoute,
    private dialog: MatDialog,
    private couchService: CouchService,
    private dialogGuard: DialogGuardService
  ) {}

  ngOnInit() {
    this.route.paramMap.pipe(takeUntil(this.onDestroy$)).pipe(switchMap((params: ParamMap) => {
      const id = `org.couchdb.user:${params.get('id')}`;
      this.isOwnUser = params.get('id') === null || params.get('id') === this.userService.get().name;
      return params.get('id') ? this.couchService.get(`_users/${id}`) : of(this.userService.get());
    })).subscribe((user) => {
      this.userDetail = user;
      this.initData();
    });
  }

  ngAfterViewChecked() {
    if (this.initializeEvents === false || this.isWaitingForEvents === true || this.examsTable === undefined) {
      return;
    }
    this.initializeEvents = false;
    this.examsTable.nativeElement.scrollLeft = this.examsTable.nativeElement.scrollWidth - this.examsTable.nativeElement.clientWidth;
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  initData() {
    this.isLoading = true;
    this.healthService.getHealthData(this.userDetail._id).pipe(
      switchMap(([ { profile, events, userKey } ]: any[]) => {
        this.userDetail = { ...profile, ...this.userDetail };
        this.healthDetail = profile;
        this.events = events || [];
        return userKey ? this.couchService.findAll('health', findDocuments({ profileId: userKey })) : of([]);
      })
    ).subscribe(eventDocs => {
      this.events = [ ...this.events, ...eventDocs ];
      this.setEventData();
      this.isLoading = false;
    }, () => {
      this.isLoading = false;
    });
  }

  goBack() {
    if (this.router.url.indexOf('profile') === -1) {
      this.router.navigate([ '..' ], { relativeTo: this.route });
    } else {
      this.router.navigate([ '../../' ], { relativeTo: this.route });
    }
  }

  examClick(eventDate) {
    if (eventDate !== 'label') {
      const event = this.events.find(e => e.date === +eventDate);
      const eventDocs$: Observable<any[]> = event._id ?
        this.healthService.getHealthData(this.userDetail._id, { docId: event._id })
        : of([ event ]);
      this.dialogGuard.open('health-exam', () => eventDocs$.pipe(map(([ eventDoc ]) =>
        this.dialog.open(HealthEventDialogComponent, {
          data: { event: eventDoc, user: this.userDetail._id, route: this.route },
          width: '50vw',
          maxHeight: '90vh'
        })
      ))).pipe(takeUntil(this.onDestroy$)).subscribe();
    }
  }

  setEventData() {
    this.eventTable.data = this.events
      .sort((a, b) => a.date - b.date)
      .reduce((eventRows, event) => eventRows.map(item => ({ ...item, [event.date]: event[item.label] })), [
        { label: 'temperature' }, { label: 'pulse' }, { label: 'bp' }, { label: 'height' },
        { label: 'weight' }, { label: 'vision' }, { label: 'hearing' }
      ]);
    this.additionalInfo = this.events.reduce((additionalInfo, event) => ({
      ...additionalInfo,
      [event.date]: {
        selfExamination: event.selfExamination,
        hasConditions: event.conditions && Object.values(event.conditions).some(value => value === true),
        hasInfo: event.hasInfo === true || Object.entries(event).find(
          ([ key, value ]: [ string, string ]) => (conditionAndTreatmentFields.indexOf(key) > -1) &&
          value !== ''
        ) !== undefined
      }
    }), {});
    this.outOfRange = this.events.reduce((outOfRange, event) => ({
      ...outOfRange,
      [event.date]: Object.fromEntries(vitals.map(vital => [ vital, isVitalOutOfRange(vital, event[vital]) ]))
    }), {});
    this.displayedColumns = Object.keys(this.eventTable.data[0]);
    this.isWaitingForEvents = false;
  }

}
