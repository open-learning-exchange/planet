import { Component, OnInit, ViewChild, AfterViewInit, OnDestroy } from '@angular/core';
import { takeUntil, finalize } from 'rxjs/operators';
import { Subject } from 'rxjs';
import { MatPaginator } from '@angular/material/paginator';
import { MatTableDataSource, MatTable, MatColumnDef, MatCellDef, MatCell, MatRowDef, MatRow, MatNoDataRow } from '@angular/material/table';
import { MatDialog } from '@angular/material/dialog';
import { MatToolbar } from '@angular/material/toolbar';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatBadge } from '@angular/material/badge';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatSelect } from '@angular/material/select';
import { DatePipe } from '@angular/common';
import { MatOption } from '@angular/material/autocomplete';
import { RouterLink } from '@angular/router';

import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { filterDropdowns } from '@shared/tables/table.helpers';
import { ChallengesService } from '@shared/challenges/challenges.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';

import { NotificationsService, notificationUserFilter } from './notifications.service';

@Component({
  templateUrl: './notifications.component.html',
  styleUrls: ['./notifications.component.scss'],
  imports: [
    MatToolbar,
    MatButton,
    MatIconButton,
    MatIcon,
    MatBadge,
    MatTooltip,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatFormField,
    MatLabel,
    MatSelect,
    MatOption,
    MatTable,
    MatColumnDef,
    MatCellDef,
    MatCell,
    RouterLink,
    MatRowDef,
    MatRow,
    MatNoDataRow,
    MatPaginator,
    DatePipe
  ]
})
export class NotificationsComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild(MatPaginator) paginator: MatPaginator;
  notifications = new MatTableDataSource<any>();
  displayedColumns = [ 'message', 'read' ];
  private onDestroy$ = new Subject<void>();
  notificationStatus = [
    { value: 'all', label: $localize`All` },
    { value: 'read', label: $localize`Read` },
    { value: 'unread', label: $localize`Unread` }
  ];
  filter = { status: 'all' };
  anyUnread = true;
  readonly isMobile = this.deviceInfoService.isMobile;

  constructor(
    private dialog: MatDialog,
    private notificationsService: NotificationsService,
    private couchService: CouchService,
    private userService: UserService,
    private challengesService: ChallengesService,
    private dialogsLoadingService: DialogsLoadingService,
    private planetMessageService: PlanetMessageService,
    private deviceInfoService: DeviceInfoService
  ) {
    this.userService.notificationStateChange$.pipe(takeUntil(this.onDestroy$)).subscribe(() => {
      this.getNotifications();
    });
  }

  ngOnInit() {
    this.notifications.filterPredicate = filterDropdowns(this.filter);
    this.getNotifications();
  }

  ngAfterViewInit() {
    this.notifications.paginator = this.paginator;
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  getNotifications() {
    const userFilter = notificationUserFilter(this.userService.get());
    this.couchService.findAll('notifications', findDocuments(
      { $or: userFilter,
      // The sorted item must be included in the selector for sort to work
        time: { $gt: 0 }
      },
      0,
      [ { time: 'desc' } ]))
      .subscribe(notifications => {
        this.notifications.data = notifications;
        this.anyUnread = this.notifications.data.some(notification => notification.status === 'unread');
      }, (err) => console.log(err.error.reason));
  }

  onFilterChange(filterValue: string) {
    this.filter['status'] = filterValue;
    this.notifications.filter = filterValue === 'all' ? '' : ' ';
  }

  readNotification(notification) {
    const updateNotificaton = { ...notification, status: 'read' };
    if (notification.status === 'unread') {
      this.dialogsLoadingService.start();
      this.couchService.put('notifications/' + notification._id, updateNotificaton).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe((data) => {
        this.notifications.data = this.notifications.data.map((n: any) => {
          if (n._id === data.id) {
            return Object.assign(updateNotificaton, { _rev: data.rev });
          }
          return n;
        });
        this.userService.setNotificationStateChange();
      }, () => this.planetMessageService.showAlert($localize`There was a problem marking this notification as read`));
    }
  }

  readAllNotification() {
    this.notificationsService.setNotificationsAsRead(this.notifications.data);
  }

  openAnnouncementDialog(notification: any) {
    this.challengesService.openChallengeDialogOnce(this.dialog, this.challengesService.getChallengeForNotification(notification))
      .pipe(takeUntil(this.onDestroy$)).subscribe();
  }
}
