import { Component, OnInit, OnDestroy, Input } from '@angular/core';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { DatePipe } from '@angular/common';
import { MatIcon } from '@angular/material/icon';
import { MatIconButton, MatButton, MatAnchor } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatList, MatListItem, MatListItemTitle, MatListItemLine, MatDivider } from '@angular/material/list';
import { MatCard, MatCardHeader, MatCardTitle, MatCardContent } from '@angular/material/card';
import { MatDialogClose } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { ChangePasswordDirective } from '@shared/auth/change-password.directive';
import { LanguageLabelComponent } from '@shared/language/language-label.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { AvatarComponent } from '@shared/ui/avatar.component';
import { FullNamePipe } from '@shared/text/full-name.pipe';
import { getGenderIcon } from '@shared/demographics/gender.constants';

import { UsersAchievementsService } from '../users-achievements/users-achievements.service';
import { educationLevel } from '../users.constants';
import { avatarMayExist, userDocPath, userRelationship } from '../users.utils';
import { TeamsService } from '../../teams/teams.service';

@Component({
  selector: 'planet-users-profile',
  templateUrl: './users-profile.component.html',
  styleUrls: ['./users-profile.scss'],
  imports: [
    MatToolbar,
    MatIcon,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    MatButton,
    RouterLink,
    MatAnchor,
    ChangePasswordDirective,
    MatList,
    MatListItem,
    MatListItemTitle,
    MatListItemLine,
    MatDivider,
    LanguageLabelComponent,
    MatCard,
    MatCardHeader,
    MatCardTitle,
    MatCardContent,
    MatDialogClose,
    DatePipe,
    TruncateTextPipe,
    AvatarComponent,
    FullNamePipe,
    MatTooltip
  ]
})
export class UsersProfileComponent implements OnInit, OnDestroy {
  user: any = {};
  userDetail: any = {};
  urlName = '';
  editable = false;
  hasAchievement = false;
  totalLogins: number | null = null;
  lastLogin = 0;
  educationLevel = educationLevel;
  readonly isMobile = this.deviceInfoService.isMobile;
  teams: any[] = [];
  enterprises: any[] = [];
  private onDestroy$ = new Subject<void>();
  @Input() planetCode: string | null = null;
  @Input() isDialog: boolean;
  get profileGenderIcon() {
    return getGenderIcon(this.userDetail?.gender);
  }
  get hasAvatarToLoad() {
    return avatarMayExist(this.userDetail, this.planetCode, this.stateService.configuration);
  }
  @Input() userName: string;

  constructor(
    private couchService: CouchService,
    private route: ActivatedRoute,
    private userService: UserService,
    private router: Router,
    private usersAchievementsService: UsersAchievementsService,
    private stateService: StateService,
    private deviceInfoService: DeviceInfoService,
    private teamsService: TeamsService
  ) {}

  ngOnInit() {
    this.user = this.userService.get();
    this.route.paramMap.subscribe((params: ParamMap) => {
      this.urlName = this.userName || params.get('name');
      this.planetCode = this.planetCode || params.get('planet');
      this.profileView();
      this.getLoginInfo(this.urlName);
      this.getTeamsAndEnterprises();
    });
    this.userService.userChange$.pipe(takeUntil(this.onDestroy$)).subscribe((user) => {
      if (user._id === this.userDetail._id && user.planetCode === this.userDetail.planetCode) {
        this.userDetail = user;
      }
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  getLoginInfo(name) {
    const createdOn = this.planetCode || this.stateService.configuration.code;
    this.couchService.findAll(
      'login_activities',
      findDocuments({ user: name, createdOn },0, [ { loginTime: 'desc' } ])
    ).subscribe((logins: any) => {
      this.totalLogins = logins.length;
      this.lastLogin = logins.length ? logins[0].loginTime : '';
    });
  }

  checkHasAchievments() {
    const id = 'org.couchdb.user:' + this.userDetail.name + '@' + this.userDetail.planetCode;
    this.usersAchievementsService.getAchievements(id).subscribe((achievements) => {
      this.hasAchievement = !this.usersAchievementsService.isEmpty(achievements);
    }, (error) => {
      console.log(error);
      this.hasAchievement = false;
    });
  }

  profileView() {
    // Only the dialog's link may show early: with an empty userDetail, planetChangePassword targets the logged-in user
    this.editable = this.isDialog && this.canEdit();
    const configuration = this.stateService.configuration;
    // A password change here saves this doc back
    const userDoc$ = userRelationship(this.planetCode, configuration) === 'local' ?
      this.userService.findUserDoc(this.urlName) :
      this.couchService.get(userDocPath(this.urlName, this.planetCode, configuration));
    userDoc$.subscribe((response) => {
      if (!response) {
        this.editable = false;
        return;
      }
      const { derived_key, iterations, password_scheme, salt, ...userDetail } = response;
      this.userDetail = userDetail;
      this.editable = this.canEdit();
      this.checkHasAchievments();
    }, (error) => {
      console.log(error);
      this.editable = false;
    });
  }

  canEdit() {
    const adminName = this.stateService.configuration.adminName?.split('@')[0];
    return userRelationship(this.planetCode, this.stateService.configuration) === 'local' && (
      this.urlName === this.userService.get().name ||
      (this.userService.doesUserHaveRole([ '_admin' ]) && !!adminName && adminName !== this.urlName)
    );
  }

  goBack() {
    const teamsUrl = this.router.url.split('/');
    const currentUser = this.userService.get();
    if (currentUser.isUserAdmin || teamsUrl[1] === 'teams') {
      this.router.navigate([ '../../' ], { relativeTo: this.route });
    } else {
      this.router.navigate([ '/' ]);
    }
  }

  getUserRoles(): string[] {
    const rolesSet = new Set<string>();
    if (this.userDetail.isUserAdmin) {
      rolesSet.add('admin');
    }
    if (this.userDetail.roles && this.userDetail.roles.length > 0) {
      this.userDetail.roles.forEach(role => rolesSet.add(role));
    }
    return Array.from(rolesSet);
  }

  getTeamsAndEnterprises() {
    this.teamsService.getTeamsByUser(this.urlName, this.planetCode).subscribe(teams => {
      this.teams = teams.filter((team: any) => !team.doc.type || team.doc.type === 'team');
      this.enterprises = teams.filter((team: any) => team.doc.type === 'enterprise');
    });
  }
}
