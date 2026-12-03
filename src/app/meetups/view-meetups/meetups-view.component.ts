import { Component, OnInit, OnDestroy, Input, Output, EventEmitter, Inject, Optional } from '@angular/core';
import { Router, ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import { finalize, map, takeUntil } from 'rxjs/operators';
import { Subject } from 'rxjs';
import { MatDialog, MatDialogRef, MAT_DIALOG_DATA, MatDialogContent, MatDialogActions, MatDialogClose } from '@angular/material/dialog';
import { NgClass, NgTemplateOutlet, TitleCasePipe, DatePipe } from '@angular/common';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { CdkScrollable } from '@angular/cdk/scrolling';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { DialogsListComponent } from '@shared/dialogs/dialogs-list.component';
import { filterSpecificFields } from '@shared/tables/table.helpers';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { ViewActionsComponent } from '@shared/ui/view-actions.component';

import { MeetupAuthorizationContext, MeetupService } from '../meetups.service';
import { UsersProfileDialogService } from '../../users/users-profile/users-profile-dialog.service';
import { assigneeKey, assigneeName as assigneeNameImport, effectiveAssignees as effectiveAssigneesImport } from '../../tasks/tasks.utils';

@Component({
  selector: 'planet-meetups-view',
  templateUrl: './meetups-view.component.html',
  styleUrls: ['./meetups-view.scss'],
  imports: [
    MatToolbar,
    MatIconAnchor,
    RouterLink,
    MatIcon,
    MatButton,
    MatTooltip,
    NgClass,
    PlanetMarkdownComponent,
    CdkScrollable,
    MatDialogContent,
    NgTemplateOutlet,
    MatDialogActions,
    MatDialogClose,
    TitleCasePipe,
    DatePipe,
    MatMenu,
    MatMenuItem,
    ViewActionsComponent
  ]
})

export class MeetupsViewComponent implements OnInit, OnDestroy {

  @Input() meetupDetail: any;
  @Input() isDialog = false;
  @Input() editable = true;
  @Input() leaderOfTeamId?: string;
  @Output() switchView = new EventEmitter<'close' | 'add'>();
  private onDestroy$ = new Subject<void>();
  get canManage(): boolean {
    return this.meetupService.canEditMeetup(this.meetupDetail, this.authorizationContext);
  }
  private get authorizationContext(): MeetupAuthorizationContext {
    return {
      leaderOfTeamId: this.leaderOfTeamId,
      readOnly: this.parent || !this.editable
    };
  }
  members = [];
  parent = this.route.snapshot.data.parent;
  listDialogRef: MatDialogRef<DialogsListComponent>;
  currentUserName = this.userService.get().name;
  dateNow: any;
  effectiveAssignees = effectiveAssigneesImport;
  assigneeName = assigneeNameImport;
  readonly isMobile = this.deviceInfoService.isMobile;

  constructor(
    public dialog: MatDialog,
    private usersProfileDialogService: UsersProfileDialogService,
    @Optional() public dialogRef: MatDialogRef<MeetupsViewComponent>,
    @Optional() @Inject(MAT_DIALOG_DATA) public data: any,
    private couchService: CouchService,
    private router: Router,
    private route: ActivatedRoute,
    private meetupService: MeetupService,
    private planetMessageService: PlanetMessageService,
    private userService: UserService,
    private dialogsListService: DialogsListService,
    private stateService: StateService,
    private dialogGuard: DialogGuardService,
    private dialogsLoadingService: DialogsLoadingService,
    private deviceInfoService: DeviceInfoService
  ) {
    this.couchService.currentTime().subscribe((date) => this.dateNow = date);
  }

  ngOnInit() {
    this.getEnrolledUsers();
    this.meetupService.meetupUpdated$.pipe(takeUntil(this.onDestroy$))
      .subscribe((meetupArray) => {
        this.meetupDetail = meetupArray[0];
      });
    if (this.meetupDetail === undefined) {
      this.route.paramMap
        .pipe(takeUntil(this.onDestroy$))
        .subscribe((params: ParamMap) => {
          const meetupId = params.get('id');
          const getOpts: any = { meetupIds: [ meetupId ] };
          if (this.parent) {
            getOpts.opts = { domain: this.stateService.configuration.parentDomain };
          }
          this.meetupService.updateMeetups(getOpts);
        }, error => console.log(error), () => console.log('complete getting meetup id'));
    }
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  joinMeetupTooltip() {
    return this.isMeetupDisabled() ? $localize`You cannot join old meetup` : '';
  }

  getEnrolledUsers() {
    // find meetupId on User shelf
    return this.couchService.post('shelf/_find', findDocuments({
      meetupIds: { $in: [ this.route.snapshot.paramMap.get('id') ] }
    }, 0)). subscribe((data) => {
      this.members = data.docs.map((res) => res._id.split(':')[1]);
    });
  }

  fixEnrolledList(remove: boolean, userName: string) {
    if (remove) {
      this.members = this.members.filter(name => name !== userName);
    } else {
      this.members.push(userName);
    }
  }

  joinMeetup() {
    if (!this.meetupDetail) {
      return;
    }
    this.dialogsLoadingService.start();
    this.meetupService.attendMeetup(this.meetupDetail._id, this.meetupDetail.participate).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      const msg = res.participate ? $localize`left` : $localize`joined`;
      this.meetupDetail.participate = !res.participate;
      this.planetMessageService.showMessage($localize`You have ${msg} meetup.`);
      this.fixEnrolledList(res.participate, this.userService.get().name);
    }, () => this.planetMessageService.showAlert(this.meetupDetail.participate ?
      $localize`There was a problem leaving this meetup` :
      $localize`There was a problem joining this meetup`
    ));
  }

  openInviteMemberDialog() {
    this.dialogGuard.open('invite-member', () =>
      this.dialogsListService.getListAndColumns('_users').pipe(
        map(res => {
          res.tableData = res.tableData.filter((tableValue: any) => this.members.indexOf(tableValue.name) === -1);
          return this.dialog.open(DialogsListComponent, {
            data: {
              okClick: this.sendInvitations.bind(this),
              filterPredicate: filterSpecificFields([ 'name' ]),
              allowMulti: true,
              itemDescription: 'members',
              nameProperty: 'name',
              ...res
            },
            maxHeight: '500px',
            width: '600px',
            autoFocus: false
          });
        })
      )
    ).pipe(takeUntil(this.onDestroy$)).subscribe(ref => this.listDialogRef = ref);
  }

  sendInvitations(selected: string[]) {
    const invites = selected.map((user: any) => this.inviteNotification(user._id, this.meetupDetail));
    this.dialogsLoadingService.start();
    this.couchService.updateDocument('notifications/_bulk_docs', { docs: invites }).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(res => {
      this.listDialogRef.close();
      this.planetMessageService.showMessage($localize`Invitation${(invites.length > 1 ? 's' : '')} sent successfully`);
    }, () => this.planetMessageService.showAlert($localize`There was an error sending these invitations`));
  }

  inviteNotification(userId, meetupDetail) {
    return {
      user: userId,
      message: $localize`<b>${this.userService.get().name}</b> would like you to join <b>"${meetupDetail.title}"</b> meetup
        ${(meetupDetail.meetupLocation ? ' at ' + meetupDetail.meetupLocation : '')}`,
      link: this.router.url,
      item: meetupDetail._id,
      type: 'meetup',
      priority: 1,
      status: 'unread',
      time: this.couchService.datePlaceholder
    };
  }

  isMeetupDisabled() {
    const meetupDate = this.meetupDetail && (this.meetupDetail.endDate ? this.meetupDetail.endDate : this.meetupDetail.startDate);
    return (this.dateNow > meetupDate) && !this.meetupDetail.participate ? true : false;
  }

  routeToEdit() {
    if (this.isDialog) {
      this.switchView.emit('add');
    } else {
      this.router.navigate([ '/meetups/update', this.meetupDetail._id ]);
    }
  }

  deleteMeetup() {
    const callback = () => {
      if (this.isDialog) {
        this.switchView.emit('close');
      }
    };
    this.meetupService.openDeleteDialog(this.meetupDetail, callback, this.authorizationContext);
  }

  openCreatorProfile(event?: Event) {
    this.openProfile(this.meetupDetail?.createdBy, this.meetupDetail?.sourcePlanet || this.meetupDetail?.sync?.planetCode, event);
  }

  openProfile(username, planetCode, event?: Event) {
    if (event) {
      event.stopPropagation();
      event.preventDefault();
      if ((event as KeyboardEvent).repeat) {
        return;
      }
    }
    this.usersProfileDialogService.open({
      member: { name: username, userPlanetCode: planetCode },
      dialogRef: this.dialogRef
    });
  }

  assigneeTrackKey(assignee): string {
    return assigneeKey(assignee, this.stateService.configuration?.code);
  }

  editTask() {
    if (this.dialogRef && this.data && this.data.onEditTask) {
      this.dialogRef.close();
      this.data.onEditTask();
    }
  }

  deleteTask() {
    if (this.dialogRef && this.data && this.data.onDeleteTask) {
      this.dialogRef.close();
      this.data.onDeleteTask();
    }
  }

}
