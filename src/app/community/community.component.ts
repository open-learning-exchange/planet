import { Component, OnInit, OnDestroy, ViewChild, ViewEncapsulation } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { NonNullableFormBuilder, FormControl, FormGroup } from '@angular/forms';
import { EMPTY, Subject, Subscription, forkJoin, iif, merge, of, throwError } from 'rxjs';
import { takeUntil, finalize, switchMap, map, catchError, tap, take, filter } from 'rxjs/operators';
import { MatTabGroup, MatTab, MatTabChangeEvent } from '@angular/material/tabs';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';
import {
  MatNavList, MatListSubheaderCssMatStyler, MatListItem, MatListItemIcon, MatListItemTitle, MatListItemMeta
} from '@angular/material/list';
import { MatTooltip } from '@angular/material/tooltip';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';

import { StateService } from '@shared/state.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import { findDocuments } from '@shared/database/mango-queries';
import { planetAndParentId } from '@shared/utils';
import { DeviceInfoService, DeviceType } from '@shared/ui/device-info.service';
import { ChallengesProgressService } from '@shared/challenges/challenges-progress.service';
import { ChallengesService } from '@shared/challenges/challenges.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetCalendarComponent } from '@shared/calendar/planet-calendar.component';
import { avatarCopyId } from '@shared/ui/avatar.component';

import { NewsService } from '../news/news.service';
import { CommunityLinkDialogComponent } from './community-link-dialog.component';
import { TeamsService } from '../teams/teams.service';
import { UsersService } from '../users/users.service';
import { CustomValidators } from '../validators/custom-validators';
import { ConfigurationCheckService } from '../configuration/configuration-check.service';
import { NewsListComponent } from '../news/news-list.component';
import { TeamsMemberComponent } from '../teams/teams-member.component';
import { CommunityListComponent } from './community-list.component';
import { NewsLabelsDialogComponent } from '../news/news-labels-dialog.component';
import { CustomVoiceLabel } from '../news/news.utils';
import { TeamsViewFinancesComponent } from '../teams/teams-view-finances.component';
import { TeamsReportsComponent } from '../teams/teams-reports/teams-reports.component';
import { LoginDialogComponent, loginDialogConfig } from '../login/login-dialog.component';

interface CommunityDescriptionForm {
  description: FormControl<string>;
}

@Component({
  selector: 'planet-community',
  templateUrl: './community.component.html',
  preserveWhitespaces: true,
  styleUrls: ['./community.scss'],
  encapsulation: ViewEncapsulation.None,
  imports: [
    MatTabGroup,
    MatTab,
    PlanetLoadingSpinnerComponent,
    NewsListComponent,
    MatIcon,
    AuthorizedRolesDirective,
    MatButton,
    MatIconButton,
    TeamsMemberComponent,
    PlanetMarkdownComponent,
    MatNavList,
    MatListSubheaderCssMatStyler,
    MatListItem,
    RouterLink,
    MatTooltip,
    MatListItemIcon,
    MatListItemTitle,
    MatListItemMeta,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    NgTemplateOutlet,
    CommunityListComponent,
    TeamsViewFinancesComponent,
    TeamsReportsComponent,
    PlanetCalendarComponent
  ]
})
export class CommunityComponent implements OnInit, OnDestroy {

  @ViewChild(MatTabGroup, { static: true }) tabGroup: MatTabGroup;
  @ViewChild('calendarTab') calendarTab?: MatTab;
  configuration: any = this.stateService.configuration || {};
  private readonly emptyVoiceLabels: CustomVoiceLabel[] = [];
  teamId = planetAndParentId(this.stateService.configuration);
  team: any = { _id: this.teamId, teamType: 'sync', teamPlanetCode: this.stateService.configuration.code, type: 'services' };
  user = this.userService.get();
  isLoggedIn = this.user._id !== undefined;
  news: any[] = [];
  links: any[] = [];
  finances: any[] = [];
  communityDataLoading = false;
  councillors: any[] = [];
  reports: any[] = [];
  onDestroy$ = new Subject<void>();
  communityDataRequest$ = new Subject<boolean>();
  newsRequestSubscription?: Subscription;
  isCommunityLeader = this.user.isUserAdmin || this.user?.roles?.indexOf('leader') > -1;
  planetCode = this.route.snapshot.paramMap.get('code');
  shareTarget: string;
  servicesDescriptionLabel: 'Add' | 'Edit';
  readonly deviceType = this.deviceInfoService.deviceType;
  readonly isMobile = this.deviceInfoService.isMobile;
  deviceTypes = DeviceType;
  newsLoading = true;
  teamLoading = true;
  teamLoaded = false;
  private communityReady = false;
  private loggedOut$ = new Subject<void>();
  private challengeChecked = false;
  currentTab = 0;
  activeReplyId: string | null = null;
  lastReplyId: string | null = null;
  attachmentMap: Record<string, any> = {};

  get isRemoteExchange(): boolean {
    return this.planetCode !== null;
  }

  get localLinks(): any[] {
    return (this.links || []).filter(link => link.teamType !== 'social');
  }

  get socialWebLinks(): any[] {
    return (this.links || []).filter(link => link.teamType === 'social');
  }

  get leadersTabLabel(): string {
    return this.configuration.planetType === 'nation' ? $localize`Nation Leaders` : $localize`Community Leaders`;
  }

  constructor(
    private dialog: MatDialog,
    private router: Router,
    private route: ActivatedRoute,
    private stateService: StateService,
    private newsService: NewsService,
    private dialogsFormService: DialogsFormService,
    private dialogsLoadingService: DialogsLoadingService,
    private teamsService: TeamsService,
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private userService: UserService,
    private usersService: UsersService,
    private challengesProgressService: ChallengesProgressService,
    private deviceInfoService: DeviceInfoService,
    private fb: NonNullableFormBuilder,
    private configurationCheckService: ConfigurationCheckService,
    private challengesService: ChallengesService
  ) {}

  localLinkTooltip(link: any): string {
    return link.teamType === 'sync' || !this.isRemoteExchange
      ? ''
      : $localize`${link.title}:linkTitle: is only available on ${this.configuration.name}:planetName:`;
  }

  ngOnInit() {
    this.configurationCheckService.checkConfiguration().pipe(takeUntil(this.onDestroy$)).subscribe();
    this.communityDataRequest$.pipe(
      switchMap(withNews => withNews ? this.loadCommunityData() : this.loadMemberData()),
      takeUntil(this.onDestroy$)
    ).subscribe(team => {
      this.team = team;
      this.servicesDescriptionLabel = this.team.description ? 'Edit' : 'Add';
      this.teamLoading = false;
      this.teamLoaded = true;
      if (!this.challengeChecked) {
        this.challengeChecked = true;
        this.communityChallenge();
      }
    });
    // planetCode is seeded from the route snapshot; the configuration listener below performs the initial load.
    // This subscription only reloads data when Angular reuses the component for a different community code.
    this.route.paramMap.pipe(
      map(params => params.get('code')),
      filter(planetCode => planetCode !== this.planetCode),
      takeUntil(this.onDestroy$)
    ).subscribe(planetCode => {
      this.planetCode = planetCode;
      this.getCommunityData();
    });
    const newsSortValue = (item: any) => item.sharedDate || item.doc.time;
    this.newsService.newsUpdated$.pipe(takeUntil(this.onDestroy$)).subscribe(news => {
      this.news = news.sort((a, b) => newsSortValue(b) - newsSortValue(a));
      this.newsLoading = false;
    }, () => this.newsLoading = false);
    this.usersService.usersListener(true).pipe(takeUntil(this.onDestroy$)).subscribe(users => {
      if (!this.isRemoteExchange) {
        this.setCouncillors(users);
      }
    });
    this.stateService.couchStateListener('child_users').pipe(takeUntil(this.onDestroy$)).subscribe(childUsers => {
      if (this.isRemoteExchange && childUsers) {
        const users = childUsers.newData.filter(user => user.planetCode === this.planetCode).map(user => ({ ...user, doc: user }));
        this.setCouncillors(users);
      }
    });
    iif(
      () => this.stateService.configuration?._id !== undefined,
      of(this.stateService.configuration),
      this.stateService.couchStateListener('configurations')
    ).pipe(takeUntil(this.onDestroy$)).subscribe(() => {
      this.getCommunityData();
    });
    this.userService.userChange$.pipe(takeUntil(this.onDestroy$)).subscribe(() => {
      const wasLoggedIn = this.isLoggedIn;
      this.user = this.userService.get();
      this.isLoggedIn = this.user._id !== undefined;
      this.isCommunityLeader = this.user.isUserAdmin || this.user?.roles?.indexOf('leader') > -1;
      if (!this.isLoggedIn) {
        // AuthGuard unsets guests too; moving a guest off Calendar would cancel the navigation it is guarding
        if (wasLoggedIn) {
          this.tabGroup.selectedIndex = 0;
        }
        this.loggedOut$.next();
        this.clearMemberData();
        this.challengeChecked = false;
      } else if (!this.teamLoaded) {
        this.getCommunityData(!this.communityReady);
      }
    });
  }

  ngOnDestroy() {
    this.newsRequestSubscription?.unsubscribe();
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  communityChallenge() {
    if (this.isRemoteExchange) {
      return;
    }
    this.challengesService.announceOnce(this.dialog, this.challengesService.getActiveChallenge()).pipe(
      map(dialogRef => ({ dialogRef, announcement: dialogRef.componentInstance })),
      switchMap(({ dialogRef, announcement }) => dialogRef.afterClosed().pipe(map(() => announcement))),
      filter(announcement => announcement.needsReminder()),
      switchMap(announcement => this.sendChallengeNotification(this.user, announcement.challenge)),
      takeUntil(merge(this.onDestroy$, this.loggedOut$))
    ).subscribe();
  }

  sendChallengeNotification(user, challenge) {
    const data = this.challengesService.createChallengeNotification(user._id, challenge, this.couchService.datePlaceholder);
    return this.couchService.updateDocument('notifications', data).pipe(
      catchError(error => error.status === 409 ? of(undefined) : throwError(error))
    );
  }

  getCommunityData(withNews = true) {
    this.communityDataRequest$.next(withNews);
  }

  private loadCommunityData() {
    this.communityReady = false;
    this.teamLoading = true;
    this.newsLoading = true;
    this.communityDataLoading = true;
    this.activeReplyId = null;
    this.news = [];
    this.clearMemberData();
    this.newsRequestSubscription?.unsubscribe();
    const planetCode = this.planetCode;
    const localConfiguration = this.stateService.configuration || {};
    const childPlanetType = this.getChildPlanetType(localConfiguration.planetType);
    const requestedTeam = this.teamObject(planetCode);
    this.shareTarget = this.isRemoteExchange ? undefined : childPlanetType;
    const configurationRequest = this.isRemoteExchange ?
      this.couchService.findAll('communityregistrationrequests', { selector: { code: planetCode } }) :
      of([ localConfiguration ]);
    return configurationRequest.pipe(
      switchMap(configurations => {
        // Configuration is for planet that is being viewed, not planet the user is on
        this.configuration = configurations[0] || {
          code: planetCode,
          name: planetCode,
          planetType: childPlanetType || 'community'
        };
        this.team = requestedTeam;
        this.teamId = this.team._id;
        this.communityReady = true;
        this.requestNews(planetCode);
        if (!this.isLoggedIn) {
          this.teamLoading = false;
          this.communityDataLoading = false;
          return EMPTY;
        }
        return this.loadMemberData();
      }),
      catchError(() => {
        this.teamLoading = false;
        this.communityDataLoading = false;
        this.newsLoading = false;
        return EMPTY;
      })
    );
  }

  private loadMemberData() {
    const stopLoading = () => {
      this.teamLoading = false;
      this.communityDataLoading = false;
    };
    this.teamLoading = true;
    this.communityDataLoading = true;
    this.requestUsers(this.planetCode);
    return this.getLinks().pipe(
      switchMap((res) => {
        this.setLinksAndFinances(res);
        return this.couchService.get(`teams/${this.team._id}`).pipe(
          catchError(err => err.status === 404 ? of(this.team) : throwError(err))
        );
      }),
      catchError(() => {
        stopLoading();
        return EMPTY;
      }),
      takeUntil(this.loggedOut$.pipe(tap(stopLoading)))
    );
  }

  private clearMemberData() {
    this.councillors = [];
    this.links = [];
    this.finances = [];
    this.reports = [];
    this.team = this.teamObject(this.planetCode);
    this.teamLoaded = false;
  }

  private getChildPlanetType(planetType: string): 'community' | 'nation' | undefined {
    return planetType === 'center' ? 'nation' : planetType === 'nation' ? 'community' : undefined;
  }

  private requestNews(planetCode?: string) {
    this.newsRequestSubscription = this.newsService.requestNews({
      selectors: {
        $or: [
          { messagePlanetCode: planetCode ? planetCode : this.configuration.code, viewableBy: 'community' },
          { viewIn: { $elemMatch: { _id: this.teamId, section: 'community' } } }
        ]
      },
      viewId: this.teamId
    });
  }

  private requestUsers(planetCode?: string) {
    if (planetCode) {
      this.stateService.requestData('child_users', 'local');
    } else {
      this.usersService.requestUsers();
    }
  }

  openAddMessageDialog(message = '') {
    if (this.isRemoteExchange) {
      return;
    }
    this.dialogsFormService.openDialogsForm(
      $localize`Add Voice`,
      [ { name: 'message', placeholder: $localize`Your Voice`, type: 'markdown', required: true, imageGroup: 'community' } ],
      { message: [ message, CustomValidators.requiredMarkdown ] },
      { autoFocus: true, confirmUnsavedChanges: true, onSubmit: this.postMessage.bind(this) }
    );
  }

  postMessage(message, _form, dialogRef) {
    if (this.isRemoteExchange) {
      return;
    }
    this.newsService.postNews({
      viewIn: [ { _id: this.teamId, section: 'community' } ],
      messageType: 'sync',
      messagePlanetCode: this.configuration.code,
      ...message
    }, $localize`Message has been posted successfully`).pipe(
      tap(() => {
        dialogRef.close();
        this.challengesProgressService.record('voice_post').subscribe();
      }),
      finalize(() => this.dialogsLoadingService.stop()),
      takeUntil(this.onDestroy$),
      // After takeUntil, so leaving the page doesn't cancel the notifications
      switchMap(() => this.notifyMembers().pipe(catchError(() => of(undefined))))
    ).subscribe({ error: () => this.planetMessageService.showAlert($localize`There was a problem saving your changes.`) });
  }

  notifyMembers() {
    return forkJoin([
      this.usersService.getAllUsers(),
      this.couchService.findAll('notifications', findDocuments({ status: 'unread', type: 'communityMessage' }))
    ]).pipe(
      switchMap(([ users, notifications ]: [ any[], any[] ]) => {
        const docs = users.filter(user => (
          this.user._id !== user._id &&
          user._id !== 'satellite' &&
          notifications.every(notification => notification.user !== user._id)
        )).map(user => this.sendNotifications(user._id, this.user._id));
        return this.couchService.updateDocument('notifications/_bulk_docs', { docs });
      })
    );
  }

  sendNotifications(user, currentUser) {
    return {
      user,
      message: $localize`<b>${currentUser.split(':')[1]}</b> posted a <b>new story</b>.`,
      link: '/',
      type: 'communityMessage',
      priority: 1,
      status: 'unread',
      time: this.couchService.datePlaceholder,
      planetCode: user.userPlanetCode
    };
  }

  teamObject(planetCode?: string) {
    const code = planetCode || this.stateService.configuration.code;
    const parentCode = planetCode ? this.stateService.configuration.code : this.stateService.configuration.parentCode;
    const teamId = planetAndParentId({ code, parentCode });
    return { _id: teamId, teamType: 'sync', teamPlanetCode: code, type: 'services' };
  }

  getLinks() {
    return this.teamsService.getTeamMembers(this.team, true).pipe(map((docs) => {
      const { link: links, transaction: finances, report: reports } = docs.reduce((docObject, doc) => {
        if (!docObject[doc.docType]) {
          docObject[doc.docType] = [];
        }
        docObject[doc.docType].push(doc);
        return docObject;
      }, { link: [], transaction: [], report: [] });
      return { links, finances, reports };
    }));
  }

  private sortLinks(links: any[]): any[] {
    return [ ...links ].sort((a, b) => {
      const orderA = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
      const orderB = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
      return orderA !== orderB ? orderA - orderB : (a.createdDate || 0) - (b.createdDate || 0);
    });
  }

  setLinksAndFinances({ links, finances, reports }) {
    this.links = this.sortLinks((links || []).map(link => ({
      ...link,
      // for backward compatibility, some old links might have 'web' as icon instead of 'website'
      icon: link.icon === 'web' ? 'website' : link.icon
    })));
    this.finances = finances;
    this.reports = reports;
    this.communityDataLoading = false;
  }

  dataChanged() {
    this.getLinks().subscribe(res => this.setLinksAndFinances(res));
  }

  setCouncillors(users) {
    const planetCode = this.planetCode ? this.planetCode : this.stateService.configuration.code;
    const councillorUsers = users
      .filter(user => planetCode === user.doc.planetCode && (user.doc.isUserAdmin || user.doc.roles.indexOf('leader')) !== -1);
    const attachmentIds = planetCode === this.stateService.configuration.code ? [] : councillorUsers
      .map(user => avatarCopyId(`org.couchdb.user:${user.doc.name}`, user.doc.planetCode))
      .filter(id => !!id);

    this.fetchMissingAttachments(attachmentIds).pipe(take(1)).subscribe(() => {
      this.councillors = councillorUsers.map(user => {
        const { _id: userId, planetCode: userPlanetCode, name } = user.doc;
        const attachmentId = avatarCopyId(`org.couchdb.user:${name}`, userPlanetCode);
        const attachmentDoc: any = this.attachmentMap[attachmentId];
        return { attachmentDoc, userDoc: user, userId, name: user.doc.name, userPlanetCode: user.doc.planetCode, ...user };
      });
    });
  }

  private fetchMissingAttachments(ids: string[]) {
    const missing = ids.filter(id => !this.attachmentMap[id]);
    if (missing.length === 0) {
      return of(undefined);
    }
    return this.couchService.findAttachmentsByIds(missing).pipe(
      tap((attachments: any[]) => {
        attachments.forEach(attachment => {
          this.attachmentMap[attachment._id] = attachment;
        });
      }),
      map(() => undefined)
    );
  }

  openLinkDialog(link?: any) {
    if (this.isRemoteExchange) {
      return;
    }
    this.dialog.open(CommunityLinkDialogComponent, {
      width: '50vw',
      panelClass: 'fit-screen-dialog',
      maxHeight: '90vh',
      data: {
        link,
        teamId: this.teamId,
        getLinks: () => this.getLinks().pipe(tap(res => this.setLinksAndFinances(res))),
        excludeIds: this.links
          .filter(item => !link || item._id !== link._id)
          .map(item => item.linkId || item.route.replace('/teams/view/', '').replace('/enterprises/view/', ''))
      }
    });
  }

  moveLink(section: any[], index: number, direction: -1 | 1) {
    if (this.isRemoteExchange) {
      return;
    }
    const reordered = [ ...section ];
    [ reordered[index], reordered[index + direction] ] = [ reordered[index + direction], reordered[index] ];
    const docs = reordered.flatMap((link, order) => link.order === order ? [] : [ { ...link, order } ]);
    this.dialogsLoadingService.start();
    this.couchService.bulkDocs('teams', docs).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe({
      next: ({ res }) => {
        if (res.some(result => result.error)) {
          this.planetMessageService.showAlert($localize`There was an error reordering links`);
          this.dataChanged();
          return;
        }
        const saved = docs.map(doc => ({ ...doc, _rev: res.find(result => result.id === doc._id).rev }));
        this.links = this.sortLinks(this.links.map(link => saved.find(doc => doc._id === link._id) || link));
      },
      error: () => this.planetMessageService.showAlert($localize`There was an error reordering links`)
    });
  }

  openDeleteLinkDialog(link) {
    if (this.isRemoteExchange) {
      return;
    }
    const deleteDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: this.couchService.updateDocument('teams', { ...link, _deleted: true }).pipe(switchMap(() => this.getLinks())),
          onNext: (res) => {
            this.setLinksAndFinances(res);
            this.planetMessageService.showMessage($localize` Deleted link: ${link.title}`);
            deleteDialog.close();
          },
          onError: () => this.planetMessageService.showAlert($localize`There was an error deleting ${link.title}`)
        },
        changeType: 'delete',
        type: 'link',
        displayName: link.title
      }
    });
  }

  confirmDeleteDescription() {
    if (this.isRemoteExchange) {
      return;
    }
    const deleteDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: this.teamsService.updateTeam({ ...this.team, description: null }).pipe(
            switchMap((updatedTeam) => {
              this.team = updatedTeam;
              this.servicesDescriptionLabel = 'Add';
              return of(updatedTeam);
            })
          ),
          onNext: () => {
            this.planetMessageService.showMessage($localize`Description deleted successfully.`);
            deleteDialog.close();
          },
          onError: () => {
            this.planetMessageService.showAlert($localize`There was an error deleting the description.`);
          }
        },
        changeType: 'delete',
        type: 'description',
        displayName: $localize`Community Description`
      }
    });
  }

  toggleShowButton(data) {
    this.activeReplyId = data._id === 'root' ? null : data._id;
  }

  openChangeTitleDialog({ member: councillor }) {
    if (this.isRemoteExchange) {
      return;
    }
    this.dialogsFormService.openDialogsForm(
      councillor.doc.leadershipTitle ? $localize`Change Leader Title` : $localize`Add Leader Title`,
      [ { name: 'leadershipTitle', placeholder: $localize`Title`, type: 'textbox' } ],
      { leadershipTitle: councillor.doc.leadershipTitle || '' },
      { autoFocus: true, onSubmit: this.updateTitle(councillor).bind(this) }
    );
  }

  updateTitle(councillor) {
    return ({ leadershipTitle }, _form, dialogRef) => {
      if (leadershipTitle === councillor.doc.leadershipTitle) {
        dialogRef.close();
        this.dialogsLoadingService.stop();
        return;
      }
      this.userService.updateUser({ ...councillor.userDoc.doc, leadershipTitle }).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe(() => {
        const msg = !leadershipTitle ?
          $localize`Title deleted` :
          !councillor.doc.leadershipTitle ?
            $localize`Title added` :
            $localize`Title updated`;
        dialogRef.close();
        this.planetMessageService.showMessage(msg);
        this.usersService.requestUsers();
      });
    };
  }

  openDescriptionDialog() {
    if (this.isRemoteExchange) {
      return;
    }
    const openedDescription = this.team.description || '';
    const formGroup: FormGroup<CommunityDescriptionForm> = this.fb.group({
      description: this.fb.control(openedDescription, { validators: [ CustomValidators.requiredMarkdown ] })
    });

    this.dialogsFormService.openDialogsForm(
      this.team.description ? $localize`Edit Description` : $localize`Add Description`,
      [
        {
          name: 'description',
          placeholder: $localize`Description`,
          type: 'markdown',
          required: true
        }
      ],
      formGroup,
      {
        autoFocus: true,
        confirmUnsavedChanges: true,
        onSubmit: ({ description }: { description: string }, _form, dialogRef) => {
          const trimmedDescription = description.trim();

          if (!trimmedDescription) {
            this.planetMessageService.showAlert($localize`Description cannot be empty.`);
            return;
          }

          this.teamsService.ensureServicesDoc().pipe(
            switchMap(servicesDoc => {
              // Merging onto the latest revision would otherwise overwrite a description saved since this dialog opened
              if ((servicesDoc.description || '') !== openedDescription) {
                this.team = servicesDoc;
                this.servicesDescriptionLabel = servicesDoc.description ? 'Edit' : 'Add';
                this.planetMessageService.showAlert($localize`Someone else changed the description. Close and reopen to see it.`);
                return EMPTY;
              }
              return this.teamsService.updateTeam({ ...servicesDoc, description: trimmedDescription });
            }),
            finalize(() => this.dialogsLoadingService.stop())
          ).subscribe({
            next: newTeam => {
              this.team = newTeam;
              this.servicesDescriptionLabel = newTeam.description ? 'Edit' : 'Add';

              const message = openedDescription
                ? $localize`Description edited successfully.`
                : $localize`Description added successfully.`;

              dialogRef.close();
              this.planetMessageService.showMessage(message);
            },
            error: () => this.planetMessageService.showAlert($localize`There was an error saving the description.`)
          });
        }
      }
    );
  }

  tabChanged({ index, tab }: Pick<MatTabChangeEvent, 'index' | 'tab'>) {
    if (this.currentTab === 0 && index !== 0 && !this.isRemoteExchange) {
      this.lastReplyId = this.activeReplyId;
    }
    if (index === 0 && this.isRemoteExchange) {
      this.activeReplyId = null;
    }
    if (!this.isRemoteExchange) {
      if (index === 0) {
        this.router.navigate([ this.lastReplyId ? `/voices/${this.lastReplyId}` : '' ]);
      } else {
        this.router.navigate([ '' ]);
      }
    }
    this.currentTab = index;
    if (!this.isLoggedIn && index !== 0 && tab !== this.calendarTab) {
      this.openLoginDialog();
    }
  }

  private openLoginDialog() {
    this.dialog.open(LoginDialogComponent, loginDialogConfig).afterClosed().pipe(takeUntil(this.onDestroy$)).subscribe(loginState => {
      if (loginState !== 'loggedIn') {
        this.tabGroup.selectedIndex = 0;
      }
    });
  }

  get customVoiceLabels(): (string | CustomVoiceLabel)[] {
    return this.team?.customVoiceLabels || this.emptyVoiceLabels;
  }

  get canManageLabels(): boolean {
    return !this.planetCode &&
      (this.isCommunityLeader || this.userService.doesUserHaveRole([ '_admin', 'manager' ]));
  }

  openManageLabelsDialog() {
    if (this.planetCode) {
      return;
    }
    this.dialog.open(NewsLabelsDialogComponent, {
      width: '500px',
      autoFocus: false,
      data: { target: 'community', team: this.team, customLabels: this.customVoiceLabels }
    }).afterClosed().subscribe((updatedLabels?: CustomVoiceLabel[]) => {
      if (updatedLabels) {
        this.team = { ...this.team, customVoiceLabels: updatedLabels };
      }
    });
  }
}
