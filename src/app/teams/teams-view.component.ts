import { Component, OnInit, OnDestroy, ViewChild, AfterViewChecked, ViewEncapsulation } from '@angular/core';
import { Router, ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatTab, MatTabGroup, MatTabLabel } from '@angular/material/tabs';
import { EMPTY, Subject, Subscription, forkJoin, of, throwError } from 'rxjs';
import { takeUntil, switchMap, finalize, map, tap, catchError, distinctUntilChanged, skip } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatIconButton, MatButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass, DatePipe } from '@angular/common';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatChipSet, MatChip } from '@angular/material/chips';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatBadge } from '@angular/material/badge';
import { MatTooltip } from '@angular/material/tooltip';

import { CouchService } from '@shared/database/couchdb.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { TablesAddDialogComponent } from '@shared/tables/tables-add-dialog.component';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { ViewActionsComponent } from '@shared/ui/view-actions.component';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetCalendarComponent } from '@shared/calendar/planet-calendar.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { planetAndParentId } from '@shared/utils';
import { UploadService } from '@shared/uploads/upload.service';

import { TeamsService } from './teams.service';
import { NewsService } from '../news/news.service';
import { ReportsService } from '../manager-dashboard/reports/reports.service';
import { ResourcesPickerDialogComponent } from '../resources/resources-picker-dialog.component';
import { TasksService } from '../tasks/tasks.service';
import { ResourcesViewerDialogComponent } from '../resources/view-resources/resources-viewer-dialog.component';
import { CustomValidators } from '../validators/custom-validators';
import { CoursesViewDetailDialogComponent } from '../courses/view-courses/courses-view-detail.component';
import { enterpriseJoinAgreement, memberCompare, memberSort, requestDateCompare } from './teams.utils';
import { ChatComponent } from '../chat/chat.component';
import { NewsListComponent } from '../news/news-list.component';
import { TeamsMemberComponent } from './teams-member.component';
import { TasksComponent } from '../tasks/tasks.component';
import { TeamsViewFinancesComponent } from './teams-view-finances.component';
import { TeamsReportsComponent } from './teams-reports/teams-reports.component';
import { SurveysComponent } from '../surveys/surveys.component';
import { ResourcesIconComponent } from '../resources/resources-icon.component';
import { hasResourceFile } from '../resources/resources.utils';
import { NewsLabelsDialogComponent } from '../news/news-labels-dialog.component';
import { CustomVoiceLabel } from '../news/news.utils';
import { assigneeMatches, isTaskAssignedTo } from '../tasks/tasks.utils';

@Component({
  templateUrl: './teams-view.component.html',
  styleUrls: ['./teams-view.scss'],
  encapsulation: ViewEncapsulation.None,
  imports: [
    MatToolbar,
    MatIconAnchor,
    MatIcon,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatButton,
    MatAnchor,
    RouterLink,
    MatChipSet,
    MatChip,
    AuthorizedRolesDirective,
    MatTabGroup,
    MatTab,
    ChatComponent,
    PlanetLoadingSpinnerComponent,
    NewsListComponent,
    MatTabLabel,
    MatCard,
    TeamsMemberComponent,
    MatBadge,
    TasksComponent,
    PlanetCalendarComponent,
    TeamsViewFinancesComponent,
    TeamsReportsComponent,
    MatTooltip,
    NgClass,
    MatCardContent,
    PlanetMarkdownComponent,
    MatMenuItem,
    SurveysComponent,
    DatePipe,
    TruncateTextPipe,
    ResourcesIconComponent,
    ViewActionsComponent
  ]
})
export class TeamsViewComponent implements OnInit, AfterViewChecked, OnDestroy {

  @ViewChild('taskTab') taskTab: MatTab;
  @ViewChild('applicantTab') applicantTab: MatTab;
  team: any;
  teamId: string;
  members = [];
  requests = [];
  private requestDocs = [];
  disableAddingMembers = false;
  displayedColumns = [ 'name' ];
  userStatus = 'unrelated';
  isUserLeader = false;
  onDestroy$ = new Subject<void>();
  hasResourceFile = hasResourceFile;
  currentUserId = this.userService.get()._id;
  dialogRef: MatDialogRef<TablesAddDialogComponent>;
  user = this.userService.get();
  news: any[] = [];
  private readonly emptyVoiceLabels: CustomVoiceLabel[] = [];
  newsLoading = true;
  private newsRequestSubscription?: Subscription;
  resources: any[] = [];
  visibleCourses: any[] = [];
  enrolledCourseIds = new Set<string>(this.userService.shelf.courseIds);
  visits: any = {};
  leader: any = {};
  planetCode: string;
  dialogPrompt: MatDialogRef<DialogsPromptComponent>;
  mode: 'team' | 'enterprise' | 'services' = this.route.snapshot.data.mode || 'team';
  readonly dbName = 'teams';
  leaderDialog: any;
  cancelDialog: any;
  finances: any[] = [];
  teamDataLoading = true;
  reports: any[] = [];
  tasks: any[];
  tabSelectedIndex = 0;
  initTab;
  taskCount = 0;
  reportsCount = 0;
  financesCount = 0;
  configuration = this.stateService.configuration;
  readonly isMobile = this.deviceInfoService.isMobile;

  get requestBadgeDescription(): string {
    return $localize`Pending join requests: ${this.requests.length}:count:`;
  }

  get taskBadgeDescription(): string {
    return $localize`Incomplete tasks: ${this.taskCount}:count:`;
  }

  constructor(
    private couchService: CouchService,
    private userService: UserService,
    private router: Router,
    private route: ActivatedRoute,
    private planetMessageService: PlanetMessageService,
    private teamsService: TeamsService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService,
    private dialogsFormService: DialogsFormService,
    private newsService: NewsService,
    private reportsService: ReportsService,
    private stateService: StateService,
    private tasksService: TasksService,
    private deviceInfoService: DeviceInfoService,
    private uploadService: UploadService
  ) {}

  ngOnInit() {
    this.planetCode = this.stateService.configuration.code;
    this.route.paramMap.pipe(takeUntil(this.onDestroy$), map((params: ParamMap) =>
      params.get('teamId') || planetAndParentId(this.stateService.configuration)
    ), distinctUntilChanged(), tap((teamId) => {
      this.teamId = teamId;
      this.initTeam(teamId);
      this.tasksService.getTasks();
    }), switchMap((teamId) => this.tasksService.tasksListener({ [this.dbName]: teamId }))
    ).subscribe(tasks => {
      this.tasks = tasks;
      this.setTasks(tasks);
    });
    this.route.paramMap.pipe(takeUntil(this.onDestroy$), skip(1)).subscribe(params => this.selectLinkedTab(params));
    this.uploadService.saved$.pipe(takeUntil(this.onDestroy$)).subscribe(() => this.getMembers().subscribe());
  }

  ngAfterViewChecked() {
    const activeTab: MatTab = this.getActiveTab(this.initTab);
    if (activeTab) {
      setTimeout(() => {
        this.tabSelectedIndex = this.tabSelectedIndex + activeTab.position;
        this.initTab = '';
      }, 0);
    }
  }

  selectLinkedTab(params: ParamMap) {
    if (params.get('voice')) {
      this.initTab = '';
      this.tabSelectedIndex = 0;
    } else if (params.get('activeTab') && this.userStatus === 'member') {
      this.initTab = params.get('activeTab');
    }
  }

  getActiveTab(initTab: string) {
    const activeTabs = {
      taskTab: this.taskTab,
      applicantTab: this.applicantTab
    };
    return activeTabs[initTab];
  }

  ngOnDestroy() {
    this.newsRequestSubscription?.unsubscribe();
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  getTeam(teamId: string) {
    return this.couchService.get(`${this.dbName}/${teamId}`).pipe(
      tap((team) => this.team = team),
      switchMap((team: any) => this.getVisibleCourses(team).pipe(
        tap((courses) => this.visibleCourses = courses),
        map(() => team)
      ))
    );
  }

  getVisibleCourses(team: any) {
    const courses = team?.courses || [];
    const courseIds = courses.map(course => course._id);
    if (courseIds.length === 0) {
      return of(courses);
    }

    return this.couchService.post('courses/_find', findDocuments(
      { _id: { $in: courseIds } }, [ '_id' ], 0, courseIds.length
    )).pipe(
      map(({ docs }) => {
        const existingIds = new Set(docs.map(course => course._id));
        return courses.filter(course => existingIds.has(course._id));
      }),
      catchError(() => of(courses))
    );
  }

  initTeam(teamId: string) {
    this.newsRequestSubscription?.unsubscribe();
    this.news = [];
    this.newsLoading = true;
    this.newsService.newsUpdated$.pipe(takeUntil(this.onDestroy$))
      .subscribe(news => {
        if (news) {
          this.news = news.map(post => ({
            ...post, public: ((post.doc.viewIn || []).find(view => view._id === teamId) || {}).public
          }));
        }
        this.newsLoading = false;
      });
    if (this.mode === 'services') {
      this.initServices(teamId);
      return;
    }
    this.getTeam(teamId).pipe(
      catchError(() => {
        this.goBack(true);
        return EMPTY;
      }),
      switchMap(() => {
        if (this.team.status === 'archived') {
          this.goBack(true);
        }
        return this.getMembers();
      }),
      switchMap(() => (this.userStatus === 'member' ? this.teamsService.teamActivity(this.team, 'teamVisit') : of([])).pipe(
        switchMap(() => this.couchService.findAll('team_activities', findDocuments({ teamId }))),
        catchError(() => of([]))
      )),
      takeUntil(this.onDestroy$)
    ).subscribe((activities) => {
      this.reportsService.groupBy(activities, [ 'user' ], { maxField: 'time' }).forEach((visit) => {
        this.visits[visit.user] = { count: visit.count, recentTime: visit.max && visit.max.time };
      });
      this.setStatus(teamId, this.leader, this.userService.get());
      this.requestTeamNews(teamId);
    }, () => {
      this.teamDataLoading = false;
      this.newsLoading = false;
      this.planetMessageService.showAlert($localize`There was a problem loading this team.`);
    });
  }

  initServices(teamId) {
    this.teamsService.ensureServicesDoc().pipe(
      switchMap(() => this.getTeam(teamId)),
      switchMap(team => {
        this.team = team;
        return this.getMembers();
      }),
      takeUntil(this.onDestroy$)
    ).subscribe({
      next: () => {
        this.leader = {};
        this.userStatus = 'member';
        this.requestTeamNews(teamId);
      },
      error: () => {
        this.teamDataLoading = false;
        this.newsLoading = false;
        this.planetMessageService.showAlert($localize`There was a problem loading the services page.`);
      }
    });
  }

  requestTeamNews(teamId) {
    const showAll = this.userStatus === 'member' || this.team.public === true;
    this.newsRequestSubscription = this.newsService.requestNews({
      selectors: {
        $or: [
          ...(showAll ? [ { viewableBy: 'teams', viewableId: teamId } ] : []),
          {
            viewIn: { $elemMatch: {
              _id: teamId, section: 'teams', ...(showAll ? {} : { public: true })
            } }
          }
        ],
      },
      viewId: teamId
    });
  }

  getMembers() {
    if (this.team === undefined) {
      this.teamDataLoading = false;
      return of([]);
    }
    this.teamDataLoading = true;
    return this.teamsService.getTeamMembers(this.team, true).pipe(switchMap((docs: any[]) => {
      const docsWithName = docs.map(mem => ({ ...mem, name: mem.userId && mem.userId.split(':')[1] }));
      this.leader = docsWithName.find(mem => mem.isLeader) || { userId: this.team.createdBy, userPlanetCode: this.team.teamPlanetCode };
      this.members = docsWithName.filter(mem => mem.docType === 'membership').sort((a, b) => memberSort(a, b, this.leader));
      this.requestDocs = docsWithName.filter(mem => mem.docType === 'request').sort(requestDateCompare);
      this.requests = this.requestDocs.filter((request, index) =>
        this.requestDocs.findIndex(other => memberCompare(other, request)) === index
      );
      // Teams created on myPlanet are stored with a limit of 0, and the services directory has none
      this.disableAddingMembers = this.team.limit > 0 && this.members.length >= this.team.limit;
      this.finances = docs.filter(doc => doc.docType === 'transaction');
      this.financesCount = this.finances.length;
      this.reports = docs.filter(doc => doc.docType === 'report');
      this.reportsCount = this.reports.length;
      this.setStatus(this.team, this.leader, this.userService.get());
      this.setTasks(this.tasks);
      return this.teamsService.getTeamResources(docs.filter(doc => doc.docType === 'resourceLink'));
    }), map(resources => this.resources = resources), finalize(() => this.teamDataLoading = false));
  }

  setTasks(tasks = []) {
    this.members = this.members.map(member => ({
      ...member,
      tasks: this.tasksService.sortedTasks(tasks.filter(task => isTaskAssignedTo(task, member, this.planetCode)), member.tasks)
    }));
    if (this.userStatus === 'member') {
      const currentMember = this.members.find(member => assigneeMatches(member, {
        userId: this.user._id,
        userPlanetCode: this.planetCode
      }, this.planetCode));
      const tasksForCount = this.isUserLeader ? tasks : currentMember?.tasks || [];
      this.taskCount = tasksForCount.filter(task => task.completed === false).length;
    }
  }

  resetData() {
    this.getMembers().subscribe();
  }

  setStatus(team, leader, user) {
    this.userStatus = 'unrelated';
    if (team === undefined) {
      return;
    }
    this.userStatus = this.isUserInMemberDocs(this.requests, user) ? 'requesting' : this.userStatus;
    this.userStatus = this.isUserInMemberDocs(this.members, user) ? 'member' : this.userStatus;
    this.isUserLeader = !!leader && memberCompare(leader, { userId: user._id, userPlanetCode: user.planetCode });
    if (this.initTab === undefined && this.userStatus === 'member' && this.route.snapshot.params.activeTab) {
      this.initTab = this.route.snapshot.params.activeTab;
    }
  }

  get canManageLabels(): boolean {
    const canManageLocalTeams = this.team?.teamPlanetCode === this.planetCode &&
      (this.user.isUserAdmin || this.userService.doesUserHaveRole([ '_admin', 'manager' ]));
    return this.isUserLeader || canManageLocalTeams;
  }

  get customVoiceLabels(): (string | CustomVoiceLabel)[] {
    return this.team?.customVoiceLabels || this.emptyVoiceLabels;
  }

  isUserInMemberDocs(memberDocs, user) {
    return memberDocs.some((memberDoc: any) => assigneeMatches(memberDoc, {
      userId: user._id,
      userPlanetCode: this.planetCode
    }, this.planetCode));
  }

  toggleMembership(team, leaveTeam) {
    return () => this.teamsService.toggleTeamMembership(
      team, leaveTeam,
      this.members.find(doc => doc.userId === this.user._id) || { userId: this.user._id, userPlanetCode: this.user.planetCode }
    ).pipe(
      catchError(error => this.refreshMembersOnError(error)),
      switchMap((newTeam) => {
        this.team = newTeam;
        return this.getMembers();
      })
    );
  }

  dialogPromptConfig(item, change) {
    return {
      leave: { request: this.toggleMembership(item, true), successMsg: $localize`left`, errorMsg: $localize`leaving` },
      archive: { request: () => this.teamsService.archiveTeam(item)().pipe(switchMap(() => this.teamsService.deleteCommunityLink(item))),
        successMsg: $localize`deleted`, errorMsg: $localize`deleting` },
      resource: {
        request: this.removeResource(item), name: item.resource &&
        item.resource.title, successMsg: $localize`removed`, errorMsg: $localize`removing`
      },
      course: { request: this.removeCourse(item), name: item.courseTitle, successMsg: $localize`removed`, errorMsg: $localize`removing` },
      remove: {
        request: this.changeMembershipRequest('removed', item), name: (item.userDoc || {}).fullName || item.name,
        successMsg: $localize`removed`, errorMsg: $localize`removing`
      },
      leader: { request: this.makeLeader(item), successMsg: $localize`given leadership to`, errorMsg: $localize`giving leadership to` }
    }[change];
  }

  openDialogPrompt(
    { tasks, ...item },
    change: 'leave' | 'archive' | 'resource' | 'remove' | 'course' | 'leader' | 'title',
    dialogParams: { changeType, type }
  ) {
    const config = this.dialogPromptConfig(item, change);
    const displayName = config.name || (item.userDoc ? item.userDoc.fullName : item.name);
    this.dialogPrompt = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: config.request(),
          onNext: (res) => {
            this.dialogPrompt.close();
            this.planetMessageService.showMessage($localize`You have ${config.successMsg} ${displayName}`);
            if (change === 'course') {
              this.team = res;
              this.visibleCourses = this.visibleCourses.filter(course => course._id !== item._id);
            }
            if (change === 'archive') {
              this.goBack();
            }
          },
          onError: () => this.planetMessageService.showAlert($localize`There was a problem ${config.errorMsg} ${displayName}`)
        },
        displayName,
        ...dialogParams
      }
    });
  }

  updateRole(member) {
    return ({ teamRole }, _form, dialogRef) => {
      this.teamsService.updateMembershipDoc(this.team, false, { ...member, role: teamRole }).pipe(
        catchError(error => this.refreshMembersOnError(error)),
        finalize(() => this.dialogsLoadingService.stop()),
        switchMap(() => this.getMembers())
      ).subscribe({
        next: () => {
          dialogRef.close();
          this.planetMessageService.showMessage($localize`Role has been updated.`);
        },
        error: () => this.dialogsFormService.showErrorMessage(dialogRef, $localize`There was a problem updating the role.`)
      });
    };
  }

  memberActionClick({ member, change }: { member, change: 'remove' | 'leader' | 'title' }) {
    if (change === 'title') {
      this.dialogsFormService.openDialogsForm(
        member.role ? $localize`Change Role` : $localize`Add Role`,
        [ { name: 'teamRole', placeholder: $localize`Role`, type: 'textbox' } ],
        { teamRole: member.role || '' },
        { autoFocus: true, onSubmit: this.updateRole(member).bind(this) }
      );
    } else {
      this.openDialogPrompt(member, change, { changeType: change, type: 'user' });
    }
  }

  changeMembershipRequest(type, memberDoc?, stopLoading = true) {
    const changeObject = this.changeObject(type, memberDoc);
    return () => {
      let membershipWriteCompleted = false;
      let notify = true;
      return changeObject.obs.pipe(
        catchError(error => this.refreshMembersOnError(error)),
        tap((result) => {
          membershipWriteCompleted = true;
          notify = type !== 'request' || result === true;
        }),
        switchMap(() => type === 'added' ? this.teamsService.removeFromRequests(this.team, memberDoc) : of({})),
        switchMap(() => type === 'removed' ?
          this.tasksService.removeAssigneeFromTasks(memberDoc.userId, memberDoc.userPlanetCode, { teams: this.teamId }) : of({})),
        switchMap(() => this.getMembers()),
        switchMap(() => notify ? this.sendNotifications(type, { members: type === 'request' ? this.members : [ memberDoc ] }) : of({})),
        map(() => changeObject.message),
        catchError(error => membershipWriteCompleted ?
          this.refreshMembersOnError(error) : throwError(error)),
        finalize(() => {
          if (stopLoading) {
            this.dialogsLoadingService.stop();
          }
        })
      );
    };
  }

  changeMembership(type, memberDoc?) {
    if (type === 'request' && this.team.type === 'enterprise') {
      this.dialogPrompt = this.dialog.open(DialogsPromptComponent, {
        data: {
          okClick: {
            request: this.changeMembershipRequest(type, memberDoc, false)(),
            onNext: (message) => {
              this.dialogPrompt.close();
              this.setStatus(this.team, this.leader, this.userService.get());
              this.planetMessageService.showMessage(message);
            },
            onError: () => {
              this.planetMessageService.showAlert(
                $localize`There was a problem requesting to join this enterprise.`
              );
            }
          },
          changeType: 'request',
          type: 'enterprise',
          displayName: this.team.name,
          rules: this.team.rules,
          extraMessage: enterpriseJoinAgreement(),
          extraMessageType: 'supplementary'
        }
      });
      return;
    }

    this.dialogsLoadingService.start();
    this.changeMembershipRequest(type, memberDoc)().subscribe({
      next: (message) => {
        this.setStatus(this.team, this.leader, this.userService.get());
        this.planetMessageService.showMessage(message);
      },
      error: () => this.planetMessageService.showAlert($localize`There was a problem updating team membership.`)
    });
  }

  cancelJoinRequest() {
    return {
      request: this.teamsService.cancelJoinRequest(this.team),
      onNext: () => {
        this.cancelDialog.close();
        this.requests = this.requests.filter(request =>
          request.userId !== this.user._id || request.userPlanetCode !== this.planetCode
        );
        this.setStatus(this.team, this.leader, this.userService.get());
        const msg = this.mode === 'enterprise'
          ? $localize`:@@enterprise-join-request-cancelled:Cancelled request to join enterprise` + ' ' + this.team.name
          : $localize`:@@team-join-request-cancelled:Cancelled request to join team` + ' ' + this.team.name;
        this.planetMessageService.showMessage(msg);
      },
      onError: () => {
        const msg = this.mode === 'enterprise'
          ? $localize`There was a problem cancelling your request to join this enterprise.`
          : $localize`There was a problem cancelling your request to join this team.`;
        this.planetMessageService.showAlert(msg);
      }
    };
  }

  openCancelJoinRequestDialog() {
    this.cancelDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: this.cancelJoinRequest(),
        showMainParagraph: false,
        extraMessage: this.mode === 'enterprise'
          ? $localize`Are you sure you want to cancel the request to join the following enterprise?`
          : $localize`Are you sure you want to cancel the request to join the following team?`,
        displayName: this.team.name
      }
    });
  }

  private changeObject(type, memberDoc?) {
    const memberName = memberDoc && memberDoc.userDoc && (memberDoc.userDoc.fullName || memberDoc.name);
    switch (type) {
      case 'request':
        return ({
          obs: this.teamsService.requestToJoinTeam(this.team, this.user),
          message: this.team.type === 'enterprise'
            ? $localize`Request to join enterprise sent`
            : $localize`Request to join team sent`
        });
      case 'removed':
        return ({
          obs: this.teamsService.toggleTeamMembership(this.team, true, memberDoc),
          message: $localize`Removed: ${memberName}`
        });
      case 'added':
        return ({
          obs: this.teamsService.toggleTeamMembership(this.team, false, { ...memberDoc, docType: 'membership' }),
          message: $localize`Accepted: ${memberName}`
        });
      case 'rejected':
        return ({
          obs: this.teamsService.removeFromRequests(this.team, memberDoc),
          message: $localize`Rejected: ${memberName}`
        });
    }
  }

  updateTeam() {
    this.teamsService.addTeamDialog(this.user._id, this.mode, this.team).subscribe({
      next: (updatedTeam) => {
        this.team = updatedTeam;
        this.planetMessageService.showMessage(
          (this.team.name || $localize`${this.configuration.name} Services Directory`) + $localize` updated successfully`);
      },
      error: (err) => this.planetMessageService.showAlert(this.teamsService.saveErrorMessage(err))
    });
  }

  openInviteMemberDialog() {
    this.dialogRef = this.dialog.open(TablesAddDialogComponent, {
      width: '80vw',
      panelClass: 'fit-screen-dialog',
      maxHeight: '90vh',
      data: {
        okClick: (selected: any[]) => this.addMembers(selected),
        excludeIds: this.members.map(user => user.userId),
        hideChildren: true,
        noSpinner: true,
        mode: 'users'
      }
    });
  }

  addMembers(selected: any[]) {
    let membershipWriteCompleted = false;
    this.dialogsLoadingService.start();
    this.teamsService.addMembers(this.team, selected, this.requestDocs).pipe(
      catchError(error => {
        this.dialogRef.close();
        return this.refreshMembersOnError(error);
      }),
      tap(() => {
        membershipWriteCompleted = true;
        this.dialogRef.close();
      }),
      switchMap(() => forkJoin([
        this.teamsService.sendNotifications('added', selected, {
          url: this.router.url, team: { ...this.team }
        }),
        this.sendNotifications('addMember', { newMembersLength: selected.length })
      ])),
      switchMap(() => this.getMembers()),
      catchError(error => membershipWriteCompleted ? this.refreshMembersOnError(error) : throwError(error)),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe({
      next: () => {
        this.planetMessageService.showMessage($localize`Member${(selected.length > 1 ? 's' : '')} added successfully`);
      },
      error: () => {
        const message = membershipWriteCompleted
          ? $localize`Members were added, but notifications or the member-list refresh failed.`
          : $localize`There was a problem adding members.`;
        this.planetMessageService.showAlert(message);
      }
    });
  }

  sendNotifications(type, { members, newMembersLength = 0 }: { members?, newMembersLength? } = {}) {
    return this.teamsService.sendNotifications(type, members || this.members, {
      newMembersLength, url: this.router.url, team: { ...this.team }
    });
  }

  openCourseDialog() {
    const initialCourses = this.team.courses || [];
    const dialogRef = this.dialog.open(TablesAddDialogComponent, {
      width: '80vw',
      panelClass: 'fit-screen-dialog',
      maxHeight: '90vh',
      data: {
        okClick: (courses: any[]) => {
          const newCourses = courses.map(course => course.doc);
          this.teamsService.updateTeam({
            ...this.team,
            courses: [ ...(this.team.courses || []), ...newCourses ].sort((a, b) => a.courseTitle.localeCompare(b.courseTitle))
          }).pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe((updatedTeam) => {
            this.team = updatedTeam;
            this.visibleCourses = [ ...this.visibleCourses, ...newCourses ]
              .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle));
            dialogRef.close();
          }, () => this.planetMessageService.showAlert($localize`There was a problem saving your changes.`));
        },
        mode: 'courses',
        excludeIds: initialCourses.map(c => c._id)
      }
    });
  }

  openAddMessageDialog(message = '') {
    this.dialogsFormService.openDialogsForm(
      $localize`Add message`,
      [ { name: 'message', placeholder: $localize`Message`, type: 'markdown', required: true, imageGroup: { teams: this.teamId } } ],
      { message: [ message, CustomValidators.requiredMarkdown ] },
      { autoFocus: true, confirmUnsavedChanges: true, onSubmit: this.postMessage.bind(this) }
    );
  }

  postMessage(message, _form, dialogRef) {
    this.newsService.postNews({
      viewIn: [ { _id: this.teamId, section: 'teams', public: this.userStatus !== 'member', name: this.team.name, mode: this.mode } ],
      messageType: this.team.teamType,
      messagePlanetCode: this.team.teamPlanetCode,
      ...message
    }, $localize`Message has been posted successfully`).pipe(
      tap(() => dialogRef.close()),
      finalize(() => this.dialogsLoadingService.stop()),
      switchMap(() => this.sendNotifications('message').pipe(catchError(() => of(undefined))))
    ).subscribe({ error: () => this.planetMessageService.showAlert($localize`There was a problem saving your changes.`) });
  }

  openManageLabelsDialog() {
    this.dialog.open(NewsLabelsDialogComponent, {
      width: '500px',
      autoFocus: false,
      data: { target: this.mode, team: this.team, customLabels: this.customVoiceLabels }
    }).afterClosed().subscribe((updatedLabels?: CustomVoiceLabel[]) => {
      if (updatedLabels) {
        this.team = { ...this.team, customVoiceLabels: updatedLabels };
      }
    });
  }

  openResourcesDialog(resource?) {
    const dialogRef = this.dialog.open(ResourcesPickerDialogComponent, {
      width: '80vw',
      panelClass: 'fit-screen-dialog',
      maxHeight: '90vh',
      data: {
        okClick: (resources: any[]) => {
          const team = this.team;
          if (resources.some(({ doc }) => this.uploadService.isPending(doc._id))) {
            dialogRef.close();
            this.dialogsLoadingService.stop();
            forkJoin(resources.map(({ doc }) => this.uploadService.whenSaved(doc._id))).pipe(
              switchMap(saved => this.teamsService.linkResourcesToTeam(resources.filter((_, index) => saved[index]), team)),
              switchMap(() => this.getMembers())
            ).subscribe({ error: () => this.planetMessageService.showAlert($localize`There was a problem saving your changes.`) });
            return;
          }
          this.teamsService.linkResourcesToTeam(resources, team).subscribe(() => {
            dialogRef.close();
            // The overlay holds until the refresh, so a reopened picker excludes the new links
            this.getMembers().pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe();
          }, () => {
            dialogRef.componentInstance.submitFailed();
            this.planetMessageService.showAlert($localize`There was a problem saving your changes.`);
          });
        },
        excludeIds: this.resources.filter(r => r.resource).map(r => r.resource._id),
        canAdd: true, db: this.dbName, linkId: this.teamId, resource
      }
    });
  }

  removeResource(resource) {
    const obs = [ this.couchService.post(this.dbName, { ...resource.linkDoc, _deleted: true }) ];
    if (resource.resource && resource.resource.private === true) {
      const { _id: resId, _rev: resRev } = resource.resource;
      obs.push(this.couchService.delete(`resources/${resId}?rev=${resRev}`));
    }
    return () => forkJoin(obs).pipe(switchMap(() => this.getMembers()));
  }

  makeLeader(member) {
    const currentLeader = this.members.find(mem => memberCompare(mem, this.leader)) || {};
    return () => this.teamsService.changeTeamLeadership(currentLeader, member).pipe(
      catchError(error => this.refreshMembersOnError(error)),
      switchMap(() => this.getMembers())
    );
  }

  private refreshMembersOnError(error) {
    return this.getMembers().pipe(
      catchError(() => of([])),
      switchMap(() => throwError(error))
    );
  }

  removeCourse(course) {
    if (!this.team.courses) {
      return of(true);
    }
    return () => this.teamsService.updateTeam({ ...this.team, courses: this.team.courses.filter(c => c._id !== course._id) });
  }

  goBack(showMissingMessage = false) {
    if (showMissingMessage) {
      this.planetMessageService.showAlert($localize`This team was not found`);
    }
    if (this.mode === 'services') {
      this.router.navigate([ '../' ], { relativeTo: this.route });
    } else {
      this.router.navigate([ '../../' ], { relativeTo: this.route });
    }
  }

  openCourseView(courseId) {
    this.dialog.open(CoursesViewDetailDialogComponent, {
      data: { courseId, returnState: { route: `${this.mode}s/view/${this.teamId}` } },
      minWidth: '600px',
      maxWidth: '90vw',
      maxHeight: '90vh',
      autoFocus: false
    });
  }

  openResource(resourceId) {
    this.dialog.open(ResourcesViewerDialogComponent, {
      data: {
        resourceId,
        returnState: { route: `${this.mode}s/view/${this.teamId}` }
      },
      autoFocus: false
    });
  }

  coverImageUrl(): string {
    return this.teamsService.coverImageUrl(this.team);
  }

}
