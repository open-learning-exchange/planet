import { Component, ElementRef, Injector, OnInit, OnDestroy, ViewChild, afterNextRender, computed } from '@angular/core';
import { Router, ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { Subject, Subscription, combineLatest } from 'rxjs';
import { filter, map, switchMap, takeUntil } from 'rxjs/operators';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatButton, MatIconButton, MatAnchor, MatFabButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass, NgTemplateOutlet } from '@angular/common';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';
import { FormsModule } from '@angular/forms';
import { MatTooltip } from '@angular/material/tooltip';
import { MatTabGroup, MatTab } from '@angular/material/tabs';
import { MatChipListbox, MatChipListboxChange, MatChipOption } from '@angular/material/chips';

import { UserService } from '@shared/auth/user.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { AiChatService } from '@shared/ai/ai-chat.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { coursesStepPrompt, stepTestPrompt } from '@shared/ai/ai-prompts.constants';
import { ChallengesProgressService } from '@shared/challenges/challenges-progress.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { CoursesService } from '../courses.service';
import { blockingStepIndex, openableResources, stepHasExam, surveyButtonText } from '../courses.utils';
import { SubmissionsService } from '../../submissions/submissions.service';
import { CoursesStepAttemptsDialogComponent } from './courses-step-attempts-dialog.component';
import { ChatWindowComponent } from '../../chat/chat-window/chat-window.component';
import { ResourcesViewerComponent } from '../../resources/view-resources/resources-viewer.component';
import { ResourcesIconComponent } from '../../resources/resources-icon.component';

@Component({
  templateUrl: './courses-step-view.component.html',
  styleUrls: ['./courses-step-view.scss'],
  imports: [
    MatToolbar,
    MatToolbarRow,
    MatIcon,
    MatButton,
    MatIconButton,
    MatAnchor,
    MatFabButton,
    MatMenuTrigger,
    MatMenu,
    MatMenuItem,
    RouterLink,
    NgClass,
    ChatWindowComponent,
    NgTemplateOutlet,
    PlanetMarkdownComponent,
    MatButtonToggleGroup,
    FormsModule,
    MatButtonToggle,
    MatTooltip,
    ResourcesViewerComponent,
    PlanetLoadingSpinnerComponent,
    ResourcesIconComponent,
    MatTabGroup,
    MatTab,
    MatChipListbox,
    MatChipOption
  ]
})

export class CoursesStepViewComponent implements OnInit, OnDestroy {

  onDestroy$ = new Subject<void>();
  stepNum = 0;
  stepDetail: any = { stepTitle: '', description: '', resources: [] };
  stepExam: any;
  conversations: any[] = [];
  courseId: string;
  maxStep = 1;
  resourceUrl = '';
  examStart = 1;
  examText: 'continue' | 'retake' | 'take' = 'take';
  surveyText: 'continue' | 'retake' | 'take' = 'take';
  surveyStatus: Subscription;
  attempts = 0;
  isUserEnrolled = false;
  resource: any;
  progress: any;
  examPassed = false;
  parent = false;
  canManage = false;
  countActivity = true;
  isGridView = !this.deviceInfoService.isMobile();
  showChat = false;
  chatOpened = false;
  chatExpanded = false;
  stepTab = 0;
  hasAIProvider = false;
  isLoading = true;
  readonly isMobile = this.deviceInfoService.isMobile;
  readonly isTabletOrSmaller = this.deviceInfoService.isTabletOrSmaller;
  readonly isShortViewport = this.deviceInfoService.isShortViewport;
  readonly usesSheet = computed(() => this.isTabletOrSmaller() || this.isShortViewport());
  @ViewChild('previewTrigger') previewButton: MatMenuTrigger;
  @ViewChild(ChatWindowComponent) chatWindow: ChatWindowComponent;
  @ViewChild('assistantFab', { read: ElementRef }) assistantFab: ElementRef<HTMLElement>;

  constructor(
    private chatService: AiChatService,
    private coursesService: CoursesService,
    private dialog: MatDialog,
    private router: Router,
    private route: ActivatedRoute,
    private stateService: StateService,
    private submissionsService: SubmissionsService,
    private userService: UserService,
    private deviceInfoService: DeviceInfoService,
    private challengesProgressService: ChallengesProgressService,
    private injector: Injector,
  ) {}

  get chatAvailable(): boolean {
    return this.hasAIProvider && !!this.stepDetail?.description;
  }

  get assistantBeside(): boolean {
    return this.chatAvailable && this.showChat && !this.usesSheet();
  }

  openAssistant() {
    this.showChat = true;
    this.chatOpened = true;
    afterNextRender(() => this.chatWindow?.focusInput(), { injector: this.injector });
  }

  closeAssistant() {
    this.showChat = false;
    this.chatExpanded = false;
    afterNextRender(() => this.assistantFab?.nativeElement.focus(), { injector: this.injector });
  }

  get hasActionButtons(): boolean {
    const hasExam = !!this.stepDetail?.exam?.questions.length;
    const hasSurvey = !!this.stepDetail?.survey?.questions.length;
    return this.attempts > 0 ||
      ((hasExam || hasSurvey) && this.isUserEnrolled) ||
      (this.canManage && (hasExam || hasSurvey)) ||
      (this.stepDetail?.resources?.length || 0) !== 0 ||
      !!this.stepDetail?.unavailableResources;
  }

  ngOnInit() {
    combineLatest(
      this.coursesService.courseUpdated$.pipe(switchMap(({ course, progress }) =>
        combineLatest([ this.coursesService.libraryStepResources(course, this.parent), this.submissionsService.attemptedTests() ])
          .pipe(map(([ library, attemptedTests ]) => ({ course, progress, library, attemptedTests })))
      )),
      this.stateService.getCouchState('exams', 'local')
    ).pipe(takeUntil(this.onDestroy$)).subscribe(
      ([ { course, progress = [], library, attemptedTests }, exams ]: [
        { course: any, progress: any, library: Map<string, any>, attemptedTests: Set<string> | undefined }, any[]
      ]) => {
        this.canManage = this.coursesService.canManageCourse(course, { readOnly: this.parent });
        if (this.redirectFromUnavailableStep(course, progress, attemptedTests)) {
          return;
        }
        this.initCourse(course, progress, library, exams);
        if (this.countActivity) {
          this.coursesService.courseActivity('visit', course, this.stepNum);
          this.countActivity = false;
        }
      });
    this.coursesService.courseNotFound$.pipe(
      filter(courseId => courseId === this.courseId),
      takeUntil(this.onDestroy$)
    ).subscribe(() => this.router.navigate([ '../../../../' ], { relativeTo: this.route, replaceUrl: true }));
    this.getSubmission();
    this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe((params: ParamMap) => {
      this.parent = this.route.snapshot.data.parent;
      this.stepNum = +params.get('stepNum'); // Leading + forces string to number
      this.courseId = params.get('id');
      this.isLoading = true;
      this.conversations = [];
      this.resetCourseStep();
      this.stepTab = 0;
      this.surveyText = 'take';
      this.coursesService.requestCourse({ courseId: this.courseId, parent: this.parent });
    });
    this.chatService.listAIProviders().pipe(takeUntil(this.onDestroy$)).subscribe((providers) => {
      this.hasAIProvider = providers.length > 0;
    });
  }

  getSubmission() {
    this.submissionsService.submissionUpdated$.pipe(takeUntil(this.onDestroy$))
      .subscribe(({ submission, attempts, passed = false }) => {
        // A slow lookup for the previous step's exam can land after Next has moved on
        if (submission.parentId !== `${this.stepDetail.exam?._id}@${this.courseId}`) {
          return;
        }
        this.examStart = (this.submissionsService.nextQuestion(submission, submission.answers.length - 1, 'passed') + 1) || 1;
        this.examText = submission.answers.length > 0 ? 'continue' : attempts === 0 ? 'take' : 'retake';
        this.attempts = attempts;
        // A stored pass stands even when no attempt here passes (another app saved it), and progress never un-passes
        this.examPassed = !!this.progress.passed || passed;
        // Progress only syncs up and myPlanet doesn't upload test passes, so a pass graded elsewhere arrives only as its attempt
        if (!this.parent && passed && !this.progress.passed) {
          this.coursesService.updateProgress({ courseId: this.courseId, stepNum: this.stepNum, passed: true });
        }
      });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  redirectFromUnavailableStep(course, progress, attemptedTests: Set<string> | undefined): boolean {
    if (course.steps.length === 0) {
      this.router.navigate([ '../../' ], { relativeTo: this.route, replaceUrl: true });
      return true;
    }
    const blocking = this.parent || this.canManage ? -1 : blockingStepIndex(course, progress, attemptedTests);
    const lastOpenStep = blocking === -1 ? course.steps.length : blocking + 1;
    // Math.max(NaN, 1) is NaN
    const targetStep = Math.min(Math.max(Math.floor(this.stepNum) || 1, 1), lastOpenStep);
    if (targetStep === this.stepNum) {
      return false;
    }
    this.router.navigate([ '../' + targetStep ], { relativeTo: this.route, replaceUrl: true });
    return true;
  }

  initCourse(course, progress, library: Map<string, any>, exams) {
    // To be readable by non-technical people stepNum param will start at 1
    const step = course.steps[this.stepNum - 1];
    this.stepDetail = { ...step, ...openableResources(step, library) };
    this.initResources();
    // Fix for multiple progress docs created.  If there are more than one for a step, then we need to call updateProgress to fix.
    const stepProgressDocs = progress.filter(p => p.stepNum === this.stepNum);
    this.progress = stepProgressDocs.find(p => p.passed) || stepProgressDocs[0] || { passed: false };
    this.examPassed = !!this.progress.passed;
    this.isUserEnrolled = !this.parent && this.checkMyCourses(course._id);
    // The exams doc is saved first, so it can be ahead of the course's copy
    const exam = this.stepDetail.exam && (exams.find(({ _id }) => _id === this.stepDetail.exam._id) || this.stepDetail.exam);
    this.stepExam = exam;
    const hasExam = stepHasExam({ exam });
    // Emptied tests and moved steps can leave a stored fail on a step without a test
    const staleFail = !hasExam && !this.progress.passed;
    if (this.isUserEnrolled && (this.progress.stepNum === undefined || stepProgressDocs.length > 1 || staleFail)) {
      this.coursesService.updateProgress({ courseId: course._id, stepNum: this.stepNum, passed: !hasExam || this.progress.passed });
    }
    this.maxStep = course.steps.length;
    if (this.stepDetail.exam) {
      this.submissionsService.openSubmission({
        parentId: this.stepDetail.exam._id + '@' + course._id,
        parent: exam,
        user: this.userService.get(),
        type: 'exam' });
    }
    const survey = this.stepDetail.survey && (exams.find(({ _id }) => _id === this.stepDetail.survey._id) || this.stepDetail.survey);
    this.surveyStatus?.unsubscribe();
    if (this.isUserEnrolled && survey?.questions?.length) {
      const parentId = `${survey._id}@${course._id}`;
      this.surveyStatus = this.submissionsService.getSubmissions(findDocuments(
        { 'user.name': this.userService.get().name, parentId },
        [ 'parentId', 'parent._rev', 'status', 'answers' ]
      )).pipe(takeUntil(this.onDestroy$)).subscribe(responses => this.surveyText = surveyButtonText(responses, parentId, survey._rev));
    }
    this.isLoading = false;
  }

  initResources() {
    this.stepDetail.resources.sort(this.coursesService.stepResourceSort);
    // Each course update brings new library docs, and the toggle group matches its value by reference
    this.resource = this.stepDetail.resources.find(resource => resource._id === this.resource?._id) || this.stepDetail.resources[0];
  }

  // direction = -1 for previous, 1 for next
  changeStep(direction) {
    const targetStep = this.stepNum + direction;
    if (targetStep < 1 || targetStep > this.maxStep) {
      return;
    }
    if (this.isLoading) {
      return;
    }
    if (direction > 0 && !this.canProceedToNextStep()) {
      return;
    }
    this.isLoading = true;
    this.countActivity = true;
    this.router.navigate([ '../' + targetStep ], { relativeTo: this.route });
    this.challengesProgressService.record('course_step').subscribe();
  }

  resetCourseStep() {
    this.resource = undefined;
    this.stepDetail = { stepTitle: '', description: '', resources: [] };
    this.attempts = 0;
  }

  canProceedToNextStep(): boolean {
    if (this.stepNum > this.maxStep) {
      return false;
    }
    if (this.canManage || this.parent) {
      return true;
    }
    if (this.stepDetail?.exam?.questions?.length > 0) {
      // The next step's lock reads saved progress, so wait for the pass to be saved or Next would bounce back
      if (this.stepDetail.passingRequired) {
        return !!this.progress?.passed;
      }
      if (!this.attempts && !this.examPassed) {
        return false;
      }
    }
    return true;
  }

  get nextStepTooltip(): string {
    if (this.isLoading) {
      return $localize`Loading...`;
    }
    if (!this.canProceedToNextStep()) {
      if (this.stepDetail?.passingRequired) {
        return this.stepNum === this.maxStep
          ? $localize`You must pass the exam to finish the course`
          : $localize`You must pass the exam to unlock the next step`;
      }
      return this.stepNum === this.maxStep
        ? $localize`You must complete the exam to finish the course`
        : $localize`You must complete the exam to unlock the next step`;
    }
    return this.stepNum === this.maxStep ? $localize`Finish course` : $localize`Next step`;
  }

  backToCourseDetail() {
    this.router.navigate([ '../../' ], { relativeTo: this.route });
    this.challengesProgressService.recordThenAnnounce(this.courseId, 'course_step', 'course_complete').subscribe();
  }

  setResourceUrl(resourceUrl: string) {
    this.resourceUrl = resourceUrl;
  }

  checkMyCourses(courseId: string) {
    return this.userService.shelf.courseIds.includes(courseId);
  }

  onResourceChange(value) {
    this.resource = value;
  }

  onResourceChipChange({ source, value }: MatChipListboxChange) {
    if (!value) {
      source.value = this.resource;
      return;
    }
    this.resource = value;
  }

  goToExam(type = 'exam', preview = false) {
    this.router.navigate(
      [
        'exam',
        {
          id: this.courseId,
          stepNum: this.stepNum,
          questionNum: type === 'survey' ? 1 : this.examStart,
          type,
          preview,
          examId: type === 'survey' ? this.stepDetail.survey._id : this.stepDetail.exam._id,
        }
      ],
      { relativeTo: this.route }
    );
  }

  openReviewDialog() {
    this.dialog.open(CoursesStepAttemptsDialogComponent, {
      width: '600px',
      minWidth: '500px',
      maxWidth: '90vw',
      maxHeight: '90vh',
      data: { parentId: `${this.stepDetail.exam._id}@${this.courseId}` }
    });
  }

  menuTriggerButtonClick(): void {
    const stepType = this.coursesService.stepHasExamSurveyBoth(this.stepDetail);
    if (stepType === 'both' || stepType === undefined) {
      return;
    }
    this.previewButton.closeMenu();
    this.goToExam(stepType, true);
  }

  get localizedStepInfo(): string {
    const stepInfo = coursesStepPrompt(this.stepDetail?.stepTitle, this.stepDetail?.description);
    const questions = (this.stepExam?.questions || []).map((question, index) =>
      [ `${index + 1}. ${question.body}`, ...(question.choices || []).map(choice => `- ${choice.text}`) ].join('\n')
    );
    return questions.length ? `${stepInfo}\n\n${stepTestPrompt(questions.join('\n'))}` : stepInfo;
  }

}
