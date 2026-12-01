import { Component, OnInit, OnDestroy, ViewChild, ElementRef, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { Subject, forkJoin, of } from 'rxjs';
import { switchMap, takeUntil, finalize } from 'rxjs/operators';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatIconButton, MatIconAnchor, MatButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass, DatePipe, KeyValuePipe } from '@angular/common';
import { MatTooltip } from '@angular/material/tooltip';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';
import { MatCard, MatCardContent } from '@angular/material/card';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { findDocuments } from '@shared/database/mango-queries';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { StateService } from '@shared/state.service';
import { couchAttachmentUrl, urlToParamObject } from '@shared/utils';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { ExistingAttachment } from '@shared/forms/file-upload.component';

import { FeedbackService } from './feedback.service';
import { UsersService } from '../users/users.service';
import {
  FEEDBACK_SCREENSHOT_TYPES, getFeedbackDisplayTitle, getFeedbackTypeIcon, normalizeFeedbackStatus, normalizeFeedbackType
} from './feedback.utils';
import { environment } from '../../environments/environment';

@Component({
  templateUrl: './feedback-view.component.html',
  styleUrls: ['./feedback-view.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    MatToolbarRow,
    MatTooltip,
    MatIconAnchor,
    AuthorizedRolesDirective,
    MatButton,
    MatFormField,
    MatLabel,
    MatInput,
    FormsModule,
    MatAnchor,
    MatCard,
    MatCardContent,
    NgClass,
    DatePipe,
    KeyValuePipe,
    TruncateTextPipe
  ]
})
export class FeedbackViewComponent implements OnInit, OnDestroy {
  readonly dbName = 'feedback';
  private readonly navigationLabels: Record<string, string> = {
    resources: $localize`Go to Resources`,
    courses: $localize`Go to Courses`,
    meetups: $localize`Go to Meetups`,
    teams: $localize`Go to Teams`,
    enterprises: $localize`Go to Enterprises`,
    users: $localize`Go to Users`,
    upgrade: $localize`Go to Upgrade`,
    dashboard: $localize`Go to Dashboard`,
    chat: $localize`Go to Chat`,
    manager: $localize`Go to Manager`,
  };
  private onDestroy$ = new Subject<void>();
  @ViewChild('chatList') chatListElement: ElementRef;
  feedback: any = {};
  user: any = {};
  newMessage = '';
  isActive = true;
  editTitleMode = false;
  showParams = 'off';
  showParamsButton = false;
  users = {};
  normalizedType = '';
  normalizedStatus = '';

  constructor(
    private couchService: CouchService,
    private userService: UserService,
    private route: ActivatedRoute,
    private planetMessageService: PlanetMessageService,
    private feedbackServive: FeedbackService,
    private router: Router,
    private dialogsLoadingService: DialogsLoadingService,
    private stateService: StateService,
    private usersService: UsersService
  ) {}

  ngOnInit() {
    this.route.paramMap.pipe(switchMap((params: ParamMap) => this.getFeedback(params.get('id'))))
      .pipe(takeUntil(this.onDestroy$))
      .subscribe((result) => {
        this.setFeedback(result);
        this.setCouchListener(result.docs[0]._id);
      }, error => console.log(error));
    this.user = this.userService.get();
    this.usersService.usersListener(true).pipe(takeUntil(this.onDestroy$)).subscribe(users => {
      this.users = users.reduce((userObject, user) => ({
        ...userObject,
        [user.doc.name]: user.fullName || user.doc.name
      }));
    });
    this.usersService.requestUsers();
  }

  ngOnDestroy() {
    this.isActive = false;
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  setFeedback(result) {
    this.feedback = result.docs[0];
    this.normalizedType = normalizeFeedbackType(this.feedback.type);
    this.normalizedStatus = normalizeFeedbackStatus(this.feedback.status);
    this.feedback.messages = this.feedback.messages.sort((a, b) => a.time - b.time);
    this.scrollToBottom();
    this.feedback.params = urlToParamObject(this.feedback.url);
    this.showParamsButton = Object.keys(this.feedback.params).length > 0;
  }

  getFeedback(id) {
    return this.couchService.post(this.dbName + '/_find', findDocuments({ _id: id }));
  }

  messageAttachments(message: { attachments?: string[] }): ExistingAttachment[] {
    return (message.attachments || []).filter(name =>
      FEEDBACK_SCREENSHOT_TYPES.includes(this.feedback._attachments?.[name]?.content_type)
    ).map(name => ({
      name,
      url: couchAttachmentUrl(environment.couchAddress, this.dbName, this.feedback._id, name)
    }));
  }

  postMessage() {
    let reopen = {};
    if (this.normalizedStatus === 'closed') {
      reopen = { status: normalizeFeedbackStatus('reopened'), closeTime: '' };
    }
    const newFeedback = Object.assign({}, this.feedback, reopen);
    // Object.assign is a shallow copy, so also copy messages array so view only updates after success
    newFeedback.messages = [].concat(
      this.feedback.messages,
      { message: this.newMessage, user: this.user.name, time: this.couchService.datePlaceholder, userPlanetCode: this.user.planetCode }
    );
    this.dialogsLoadingService.start();
    this.couchService.updateDocument(this.dbName, newFeedback)
      .pipe(switchMap((res) => {
        this.newMessage = '';
        return forkJoin([ this.getFeedback(res.id), this.sendNotifications() ]);
      }), finalize(() => this.dialogsLoadingService.stop())
      ).subscribe(
        ([ feedback, notificationRes ]) => {
          this.setFeedback(feedback);
        },
        error => this.planetMessageService.showAlert($localize`There was an error adding your message`)
      );
  }

  sendNotifications() {
    const link = '/feedback/view/' + this.feedback._id;
    const users: any[] = this.feedback.messages.filter((message, index, messages) =>
      messages.findIndex(m => m.user === message.user) === index && message.user !== this.user.name
    ).map(message => (
      { user: `org.couchdb.user:${message.user}`, userPlanetCode: message.userPlanetCode || this.stateService.configuration.code }
    ));
    const notificationDoc = ({ user, userPlanetCode }) => ({
      user,
      message: $localize`You have unread messages in feedback`,
      link,
      type: 'feedbackReply',
      priority: 1,
      status: 'unread',
      time: this.couchService.datePlaceholder,
      userPlanetCode
    });
    return this.couchService.findAll('notifications', findDocuments({ link, type: 'feedbackReply', status: 'unread' })).pipe(
      switchMap((notifications: any[]) => {
        const newNotifications = users.filter(user => notifications.findIndex(notification => notification.user === user.user) === -1)
          .map(user => notificationDoc(user));
        return newNotifications.length === 0 ? of({}) : this.couchService.bulkDocs('notifications', newNotifications);
      })
    );
  }

  changeEditTitleMode(mode) {
    this.editTitleMode = mode;
  }

  setTitle() {
    this.dialogsLoadingService.start();
    this.couchService.put(this.dbName + '/' + this.feedback._id, this.feedback).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(
      (res) => {
        this.editTitleMode = false;
        this.feedback._rev = res.rev;
      },
      () => this.planetMessageService.showAlert($localize`There was an error changing title`)
    );
  }

  setCouchListener(id) {
    this.couchService.stream('GET', this.dbName + '/_changes?feed=continuous&since=now')
      .pipe(
        takeUntil(this.onDestroy$),
        switchMap(() => this.getFeedback(id))
      )
      .subscribe(this.setFeedback.bind(this), error => console.log(error), () => {
        // Feed times out after one minute, so resubscribe until ngOnDestrpy runs.
        if (this.isActive) {
          this.setCouchListener(id);
        }
      });
  }

  closeFeedback(feedback) {
    this.dialogsLoadingService.start();
    this.feedbackServive.closeFeedback(feedback).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(
      () => this.router.navigate([ '/feedback' ]),
      () => this.planetMessageService.showAlert($localize`There was an error closing this feedback.`)
    );
  }

  openFeedback(feedback) {
    this.dialogsLoadingService.start();
    this.feedbackServive.openFeedback(feedback)
      .pipe(switchMap(() => this.getFeedback(feedback.id)), finalize(() => this.dialogsLoadingService.stop()))
      .subscribe(
        res => this.setFeedback(res),
        error => this.planetMessageService.showAlert($localize`There has been an error opening the feedback.`)
      );
  }

  scrollToBottom() {
    this.chatListElement.nativeElement.scrollTo({ top: this.chatListElement.nativeElement.scrollHeight, behavior: 'smooth' });
  }

  toggleParams() {
    this.showParams = this.showParams === 'off' ? 'on' : 'off';
  }

  get feedbackNavigationLabel(): string {
    return this.navigationLabels[this.feedback?.state] || '';
  }

  get feedbackDisplayTitle(): string {
    return getFeedbackDisplayTitle(this.feedback);
  }

  get feedbackTypeIcon(): string {
    return getFeedbackTypeIcon(this.normalizedType);
  }

  get isClosed(): boolean {
    return this.normalizedStatus === 'closed';
  }

}
