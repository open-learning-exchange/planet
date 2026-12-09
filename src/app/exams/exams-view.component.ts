import { Component, OnInit, OnDestroy, Input, ViewChild } from '@angular/core';
import {
  FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule
} from '@angular/forms';
import { Router, ActivatedRoute, ParamMap } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { EMPTY, Observable, Subject, forkJoin, of, throwError } from 'rxjs';
import { takeUntil, switchMap, catchError, finalize, map } from 'rxjs/operators';
import { DatePipe, Location, NgTemplateOutlet } from '@angular/common';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenuTrigger, MatMenu, MatMenuContent, MatMenuItem } from '@angular/material/menu';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatDrawer, MatDrawerContainer, MatDrawerContent } from '@angular/material/sidenav';

import { UserService } from '@shared/auth/user.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { ChallengesProgressService } from '@shared/challenges/challenges-progress.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { UnsavedChangesPromptComponent } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { deepEqual } from '@shared/utils';

import { CoursesService } from '../courses/courses.service';
import { blockingStepIndex } from '../courses/courses.utils';
import { SubmissionsService } from '../submissions/submissions.service';
import { Exam, ExamQuestion } from './exams.model';
import { ExamsQuestionFrameComponent } from './exams-question-frame.component';
import { ExamsPageComponent } from './exams-page.component';
import { ExamsQuestionListComponent } from './exams-question-list.component';
import { ExamsTakeWidgetComponent } from './exams-take/exams-take-widget.component';
import {
  ExamAnswerOption, ExamAnswerValue, isExamAnswerOption, examAnswerValidator
} from './exams-take/exam-answer.helpers';

interface ExamViewForm {
  answer: FormControl<ExamAnswerValue>;
}

@Component({
  selector: 'planet-exams-view',
  templateUrl: './exams-view.component.html',
  styleUrls: [ './exams-view.component.scss' ],
  imports: [
    MatToolbar,
    MatIconAnchor,
    MatIcon,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatMenuContent,
    MatMenuItem,
    PlanetMarkdownComponent,
    MatFormField,
    MatLabel,
    FormsModule,
    ReactiveFormsModule,
    PlanetMarkdownTextboxComponent,
    MatRadioGroup,
    MatRadioButton,
    MatButton,
    MatDrawerContainer,
    MatDrawer,
    MatDrawerContent,
    NgTemplateOutlet,
    DatePipe,
    ExamsQuestionFrameComponent,
    PlanetLoadingSpinnerComponent,
    ExamsPageComponent,
    ExamsQuestionListComponent,
    ExamsTakeWidgetComponent
  ]
})
export class ExamsViewComponent implements OnInit, OnDestroy, CanComponentDeactivate {

  @Input() isDialog = false;
  @Input() exam: Exam;
  @Input() submission: any;
  @Input() mode: 'take' | 'grade' | 'view' = 'take';
  @Input() questionNum = 0;
  @Input() previewExamType: any;
  previewMode = false;
  onDestroy$ = new Subject<void>();
  question: ExamQuestion;
  stepNum = 0;
  maxQuestions = 0;
  statusMessage = '';
  title = '';
  grade;
  submissionId: string;
  submittedBy = '';
  updatedOn = '';
  fromSubmission = false;
  examType = this.route.snapshot.data.mySurveys === true || this.route.snapshot.paramMap.has('surveyId') ? 'survey' : 'exam';
  isNewQuestion = true;
  unansweredQuestions: number[];
  isComplete = false;
  comment: string;
  initialLoad = true;
  isLoading = true;
  courseId: string;
  teamId = this.route.snapshot.params.teamId || null;
  currentAnswer: ExamAnswerValue | null = null;
  slideDirection: 'right' | 'left' = 'right';
  slideAnimationVariant: 'a' | 'b' = 'a';
  isInternalNavigation = false;
  isFinished = false;
  currentSubmission: any;
  answeredQuestions: boolean[] = [];
  responseIds: string[] = history.state?.responseIds || [];
  readonly isMobile = this.deviceInfoService.isMobile;
  drawerOpened = !this.isMobile();

  @ViewChild(MatDrawerContent) drawerContent?: MatDrawerContent;

  readonly examForm: FormGroup<ExamViewForm>;
  get answer(): FormControl<ExamAnswerValue> {
    return this.examForm.controls.answer;
  }
  get isScoredQuestion(): boolean {
    return (this.question?.correctChoice || '').length > 0;
  }
  get showPage(): boolean {
    return this.examType === 'survey' && this.mode === 'view';
  }
  get showDrawer(): boolean {
    return !this.isDialog && !this.previewMode && this.maxQuestions > 1;
  }
  // Readers of a submission (notifications, course progress) expect answers without gaps
  get lastPickable(): number {
    return this.mode === 'take' && this.unansweredQuestions?.length ? this.unansweredQuestions[0] - 1 : this.maxQuestions - 1;
  }
  get responseIndex(): number {
    return this.responseIds.indexOf(this.submissionId);
  }
  get disableFrameNext(): boolean {
    return this.isLoading ||
      this.questionNum === this.maxQuestions ||
      (!this.previewMode && this.mode !== 'view' && (!this.answer.valid || this.grade === undefined || this.grade === null));
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private coursesService: CoursesService,
    private submissionsService: SubmissionsService,
    private userService: UserService,
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService,
    private formBuilder: FormBuilder,
    private location: Location,
    private challengesProgressService: ChallengesProgressService,
    private deviceInfoService: DeviceInfoService,
  ) {
    this.examForm = this.formBuilder.group({
      answer: this.formBuilder.control<ExamAnswerValue>(null, { validators: examAnswerValidator })
    });
  }

  ngOnInit() {
    this.setCourseListener();
    this.setSubmissionListener();
    this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe((params: ParamMap) => {
      this.previewMode = params.get('preview') === 'true' || this.isDialog;
      this.questionNum = +params.get('questionNum') || this.questionNum;
      if (this.previewMode) {
        ((this.exam || this.submission) ? of({}) : this.couchService.get(`exams/${params.get('examId')}`)).subscribe(
          (res) => {
            this.exam = this.exam || res;
            this.examType = params.get('type') || this.previewExamType;
            this.setExamPreview();
          },
          (err) => {
            this.planetMessageService.showAlert($localize`Preview is not available for this test`);
            this.goBack();
          }
        );
        return;
      }
      this.setExam(params);
      this.courseId = params.get('id');
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  canDeactivate(): Observable<boolean> | boolean {
    // The router re-runs this guard whenever questionNum changes, whether the component navigated
    // itself or the learner used browser history.  Clearing the flag re-arms the next exit.
    if (this.isInternalNavigation || this.isFinished || this.isSameExamDestination()) {
      this.isInternalNavigation = false;
      return true;
    }
    if (this.mode !== 'take' || this.previewMode) {
      return true;
    }
    const answer = this.answer.value;
    const hasAnswer = answer !== null && answer !== undefined && answer !== '' &&
      (!Array.isArray(answer) || answer.length > 0);
    const recordingSurvey = this.route.snapshot.paramMap.has('surveyId');
    if (recordingSurvey && !hasAnswer && !this.submissionId) {
      return true;
    }
    const willSaveAnswer = !recordingSurvey && hasAnswer && this.answer.valid && !!this.question && !this.isScoredQuestion;
    let extraMessage: string | undefined;
    if (recordingSurvey && this.submissionId) {
      extraMessage = $localize`You cannot continue this response from the survey list after leaving.`;
    } else if (hasAnswer) {
      extraMessage = willSaveAnswer ? $localize`Your answer will be saved.` : $localize`Your current answer will not be saved.`;
    }
    return UnsavedChangesPromptComponent.open(this.dialog, {
      type: this.examType === 'survey' ? 'survey' : 'exam',
      extraMessage,
      extraMessageType: 'supplementary'
    }).pipe(
      switchMap(confirmed => {
        if (!confirmed) {
          return of(false);
        }
        // Scored questions are only submitted from the next button, where a wrong answer shows
        // feedback and lets the learner try again, so leaving must never grade one for them.
        if (!willSaveAnswer) {
          return of(true);
        }
        this.dialogsLoadingService.start();
        return this.createAnswerObservable().obs.pipe(
          map(() => true),
          catchError(() => {
            this.planetMessageService.showAlert($localize`Your answer could not be saved`);
            return of(false);
          }),
          finalize(() => this.dialogsLoadingService.stop())
        );
      })
    );
  }

  // Only questionNum may differ between two views of one test, so any other change of destination
  // -- a different submission, mode or test id -- still counts as leaving
  isSameExamDestination(): boolean {
    const destination = this.router.currentNavigation()?.finalUrl;
    const identity = (url: string) => {
      const [ path, ...params ] = url.split(';');
      return [ path, ...params.filter(param => !param.startsWith('questionNum=')).sort() ].join(';');
    };
    return !!destination && identity(this.router.serializeUrl(destination)) === identity(this.router.url);
  }

  setExam(params) {
    this.stepNum = +params.get('stepNum');
    this.examType = params.get('type') || this.examType;
    const courseId = params.get('id');
    const submissionId = params.get('submissionId');
    const surveyId = params.get('surveyId');
    const mode = params.get('mode');
    this.mode = mode || this.mode;
    this.isFinished = false;
    this.isInternalNavigation = false;
    // Params only change by moving to a question, including via browser history, so the stored
    // answer for the destination has to be restored again
    this.isNewQuestion = true;
    this.answer.setValue(null);
    this.currentAnswer = null;
    // The frame's own scroll reset finds the page, not the drawer content that scrolls
    this.drawerContent?.scrollTo({ top: 0 });
    if (submissionId) {
      if (submissionId !== this.submissionId) {
        this.isLoading = true;
      }
      this.fromSubmission = true;
      this.mode = mode || 'grade';
      this.grade = mode === 'take' ? 0 : undefined;
      this.comment = undefined;
      this.submissionsService.openSubmission({ submissionId, status: params.get('status') });
    } else if (courseId) {
      this.coursesService.requestCourse({ courseId });
      this.statusMessage = '';
      this.grade = 0;
    } else if (surveyId) {
      this.grade = this.mode === 'take' ? 0 : undefined;
      this.comment = undefined;
      this.setRecordingSurvey(surveyId, params.get('surveyTeamId'));
    }
  }

  setRecordingSurvey(surveyId: string, teamId: string | null) {
    this.submissionId = undefined;
    this.fromSubmission = false;
    this.initialLoad = true;
    this.isLoading = true;
    const recordingSurvey = this.router.currentNavigation()?.extras.state?.['recordingSurvey'] || history.state?.recordingSurvey;
    const survey$ = this.couchService.get(`exams/${surveyId}`).pipe(catchError(error => {
      if (error.status !== 404) {
        return throwError(error);
      }
      if (recordingSurvey?._id === surveyId) {
        return of(recordingSurvey);
      }
      return this.couchService.post('submissions/_find', { selector: { parentId: surveyId }, limit: 1 }).pipe(
        map((res: any) => {
          const parent = res.docs?.[0]?.parent;
          if (parent?._id !== surveyId) {
            throw error;
          }
          return parent;
        })
      );
    }));
    forkJoin([
      survey$,
      teamId ? this.couchService.get(`teams/${teamId}`) : of(null)
    ]).pipe(takeUntil(this.onDestroy$)).subscribe(([ survey, team ]: [ any, any ]) => {
      this.title = survey.name;
      this.setTakingExam(survey, survey._id, 'survey', team ? { _id: team._id, name: team.name, type: team.type } : undefined, true);
    }, () => {
      this.planetMessageService.showAlert($localize`There was a problem recording the survey.`);
      this.isInternalNavigation = true;
      this.goBack();
    });
  }

  setExamPreview() {
    this.answer.setValue(null);
    this.grade = 0;
    this.statusMessage = '';
    const exam = this.submission ? this.submission.parent : this.exam;
    this.setQuestion(exam.questions);
    if (this.submission) {
      this.submittedBy = this.submission.user.name;
      this.updatedOn = this.submission.lastUpdateTime;
      this.setViewAnswerText(this.submission.answers[this.questionNum - 1]);
    }
    this.isLoading = false;
  }

  // target: a question picked from the list, reached once the answer saves
  nextQuestion({ nextClicked = false, isFinish = false, target }: { nextClicked?: boolean, isFinish?: boolean, target?: number } = {}) {
    this.dialogsLoadingService.start();
    const { correctAnswer, obs }: { correctAnswer?: boolean | undefined, obs: any } = this.createAnswerObservable(isFinish);
    const previousStatus = this.previewMode ? 'preview' : this.submissionsService.submission.status;
    // Only navigate away from page until after successful post (ensures DB is updated for submission list)
    obs.pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe(({ nextQuestion }) => {
      if (correctAnswer === false) {
        this.statusMessage = 'incorrect';
        this.answer.setValue(null);
        this.currentAnswer = null;
      } else {
        // Re-grading a complete submission saves as complete again, which isn't a reason to leave
        const keepTarget = target !== undefined && (nextQuestion !== -1 || previousStatus === 'complete');
        this.routeToNext(keepTarget ? target : nextQuestion, previousStatus);
        if (isFinish) {
          this.challengesProgressService.recordThenAnnounce(
            this.courseId, 'survey_complete', 'exam_pass', 'course_step', 'course_complete'
          ).subscribe();
        }
      }
    }, () => this.planetMessageService.showAlert($localize`Your answer could not be saved`));
  }

  openResponse(offset: number) {
    this.router.navigate(
      [ { ...this.route.snapshot.params, submissionId: this.responseIds[this.responseIndex + offset] } ],
      { relativeTo: this.route, queryParamsHandling: 'preserve', state: { responseIds: this.responseIds } }
    );
  }

  selectQuestion(index: number) {
    if (this.isMobile()) {
      this.drawerOpened = false;
    }
    if (this.showPage) {
      document.getElementById(`question-${index + 1}`)?.scrollIntoView({ block: 'start' });
      return;
    }
    if (this.pickSavesFirst()) {
      this.nextQuestion({ target: index });
    } else {
      this.moveQuestion(index + 1 - this.questionNum);
    }
  }

  pickSavesFirst(): boolean {
    if (this.mode === 'grade') {
      const saved = this.currentSubmission?.answers[this.questionNum - 1] || {};
      return this.grade !== undefined && this.grade !== null &&
        (this.grade !== saved.grade || (this.comment || '') !== (saved.gradeComment || ''));
    }
    return this.mode === 'take' && this.answer.valid && (this.currentAnswer === null || !deepEqual(this.answer.value, this.currentAnswer));
  }

  nextFromFrame() {
    if (this.previewMode || this.mode === 'view') {
      this.moveQuestion(1);
      return;
    }
    this.nextQuestion();
  }

  routeToNext(nextQuestion, previousStatus) {
    this.statusMessage = this.isComplete && this.mode === 'take' ? 'complete' : '';
    if (nextQuestion > -1 && nextQuestion < this.maxQuestions) {
      this.moveQuestion(nextQuestion - this.questionNum + 1);
      return;
    }
    if (this.isDialog) {
      return;
    }
    this.examComplete();
    if (this.examType === 'survey' && !this.previewMode) {
      this.submissionsService.sendSubmissionNotification(this.route.snapshot.data.newUser, previousStatus === 'complete');
    }
  }

  moveQuestion(direction: number) {
    if (direction !== 0) {
      this.slideDirection = direction > 0 ? 'right' : 'left';
      this.slideAnimationVariant = this.slideAnimationVariant === 'a' ? 'b' : 'a';
    }
    if (this.isDialog) {
      this.questionNum = this.questionNum + direction;
      this.setExamPreview();
      return;
    }
    // A zero direction keeps the same url, which the router skips without running the guard, so
    // flagging it would leave the next real exit unprompted
    this.isInternalNavigation = direction !== 0;
    if (direction > 0 && this.route.snapshot.params.surveyId && !this.route.snapshot.params.submissionId && this.submissionId) {
      const currentQuestion = this.router.createUrlTree([
        { ...this.questionRouteParams(), questionNum: this.questionNum }
      ], { relativeTo: this.route });
      this.location.replaceState(this.router.serializeUrl(currentQuestion), '', history.state);
    }
    this.router.navigate(
      [ { ...this.questionRouteParams(), questionNum: this.questionNum + direction } ],
      { relativeTo: this.route, queryParamsHandling: 'preserve' }
    );
    this.isNewQuestion = true;
  }

  questionRouteParams() {
    const params = this.route.snapshot.params;
    return params.surveyId && !params.submissionId && this.submissionId ?
      { ...params, submissionId: this.submissionId, status: 'pending' } :
      params;
  }

  examComplete() {
    this.isFinished = true;
    this.isInternalNavigation = true;
    if (this.route.snapshot.data.newUser === true) {
      this.router.navigate(
        [ '/users/submission', { id: this.submissionId } ],
        { queryParams: { teamId: this.teamId },
          state: { title: this.title} }
      );
    } else {
      this.goBack();
    }
  }

  goBack() {
    const surveyid = this.route.snapshot.params['surveyid'];
    this.isLoading = false;
    this.router.navigate([ this.route.snapshot.params.snap ? '../../' : '../',
      this.mode === 'take' ? {} :
      { type: this.mode === 'grade' ? 'exam' : 'survey', ...(surveyid ? { surveyid } : {}) }
    ], { relativeTo: this.route, queryParamsHandling: 'preserve' });
    this.isNewQuestion = true;
  }

  setTakingExam(exam, parentId, type, team?: { _id: string, name: string, type: string }, startNew = false) {
    const user = this.route.snapshot.data.newUser === true ? {} : this.userService.get();
    this.setQuestion(exam.questions);
    const submission = {
      parentId,
      parent: exam,
      user,
      type,
      team };
    if (startNew) {
      this.submissionsService.startNewSubmission(submission);
    } else {
      this.submissionsService.openSubmission(submission);
    }
  }

  setQuestion(questions: any[]) {
    this.question = questions[this.questionNum - 1];
    this.maxQuestions = questions.length;
    this.answer.markAsPristine();
    this.answer.markAsUntouched();
  }

  setCourseListener() {
    this.coursesService.courseUpdated$.pipe(
      takeUntil(this.onDestroy$),
      switchMap(({ course, progress }: { course: any, progress: any }) => {
        if (this.route.snapshot.paramMap.has('submissionId') || this.route.snapshot.paramMap.has('surveyId') || this.fromSubmission) {
          return EMPTY;
        }
        // To be readable by non-technical people stepNum & questionNum param will start at 1
        const examId = this.route.snapshot.paramMap.get('examId');
        const configuredStepIndex = examId ?
          course.steps.findIndex(courseStep => courseStep[this.examType]?._id === examId) :
          -1;
        if (configuredStepIndex > -1) {
          this.stepNum = configuredStepIndex + 1;
        }
        const step = course.steps[configuredStepIndex > -1 ? configuredStepIndex : this.stepNum - 1];
        if (!step?.[this.examType]?._id) {
          this.planetMessageService.showAlert($localize`This test is not available`);
          this.isInternalNavigation = true;
          this.goBack();
          return EMPTY;
        }
        const blocking = this.previewMode || this.coursesService.canManageCourse(course) ? -1 : blockingStepIndex(course.steps, progress);
        if (blocking > -1 && this.stepNum - 1 > blocking) {
          this.isInternalNavigation = true;
          this.router.navigate([ '/courses/view', course._id, 'step', blocking + 1 ], { replaceUrl: true });
          return EMPTY;
        }
        this.title = step.stepTitle;
        return forkJoin([ of(course), of(step), this.couchService.get(`exams/${step[this.examType]._id}`).pipe(catchError(() => of(0))) ]);
      })
    ).subscribe(([ course, step, exam ]: any[]) => {
      const type = this.examType;
      const takingExam = exam ? exam : step[type];
      this.setTakingExam(takingExam, takingExam._id + '@' + course._id, type);
      this.isLoading = false;
    });
  }

  setSubmissionListener() {
    this.submissionsService.submissionUpdated$.pipe(takeUntil(this.onDestroy$)).subscribe(({ submission }) => {
      this.submittedBy = this.submissionsService.submissionName(submission.user);
      this.updatedOn = submission.lastUpdateTime;
      const questions = submission.parent.questions || [];
      this.unansweredQuestions = questions.reduce((unanswered, q, index) => [
        ...unanswered, ...((submission.answers[index] && submission.answers[index].passed) ? [] : [ index + 1 ])
      ], []);
      this.submissionId = submission._id;
      this.currentSubmission = submission;
      this.answeredQuestions = questions.map((_, index) =>
        this.mode === 'grade' ? submission.answers[index]?.grade !== undefined :
        this.mode === 'view' ? this.submissionsService.validAnswer(submission.answers[index]?.value) :
        !this.unansweredQuestions.includes(index + 1));
      const ans = submission.answers[this.questionNum - 1] || {};
      if (this.fromSubmission === true) {
        this.examType = submission.type === 'survey' ? 'survey' : 'exam';
        this.title = submission.parent.name;
        this.setQuestion(questions);
        this.grade = (ans && ans.grade !== undefined) ? ans.grade : this.grade;
        this.comment = ans && ans.gradeComment;
      }
      if (this.initialLoad && this.mode === 'take' && this.unansweredQuestions.length > 0) {
        const nextUnansweredQuestion = this.unansweredQuestions[0];
        if (this.questionNum !== nextUnansweredQuestion) {
          this.questionNum = nextUnansweredQuestion;
          this.isInternalNavigation = true;
          this.router.navigate([ {
            ...this.questionRouteParams(),
            questionNum: this.questionNum
          } ], { relativeTo: this.route });
        }
        this.initialLoad = false;
      }
      if (this.mode === 'take' && this.isNewQuestion) {
        this.currentAnswer = ans?.value !== undefined ? ans.value : null;
      } else if (this.mode !== 'take') {
        this.setViewAnswerText(ans);
      }
      this.isNewQuestion = false;
      this.isComplete = this.unansweredQuestions && this.unansweredQuestions.every(number => this.questionNum === number);
      this.isLoading = false;
    });
  }

  calculateCorrect() {
    const value = this.answer.value;
    const answers = Array.isArray(value) ? value : isExamAnswerOption(value) ? [ value ] : [];
    const answerIds = answers
      .map(ans => typeof ans === 'string' ? ans : ans?.id)
      .filter((id): id is string => !!id);

    if (answerIds.length === 0) {
      return undefined;
    }

    const isMultiCorrect = (correctChoice: string[], ans: string[]) => (
      correctChoice.every(choice => ans.includes(choice)) &&
      ans.every(answer => correctChoice.includes(answer))
    );

    return this.question.correctChoice instanceof Array ?
      isMultiCorrect(this.question.correctChoice, answerIds) :
      answerIds[0] === this.question.correctChoice;
  }

  createAnswerObservable(isFinish = false) {
    switch (this.mode) {
      case 'take':
        const correctChoice = this.question.correctChoice || '';
        const correctAnswer = correctChoice.length > 0 ? this.calculateCorrect() : undefined;
        const obs = this.previewMode ?
          of({ nextQuestion: this.questionNum }) :
          this.submissionsService.submitAnswer(this.answer.value, correctAnswer, this.questionNum - 1, isFinish);
        return { obs, correctAnswer };
      case 'grade':
        return { obs: this.submissionsService.submitGrade(this.grade, this.questionNum - 1, this.comment) };
      default:
        return { obs: of({ nextQuestion: this.questionNum }) };
    }
  }

  setViewAnswerText(answer: any) {
    const answerValue = answer.value as ExamAnswerValue | null;
    this.answer.setValue(Array.isArray(answerValue) ? answerValue.map((a: ExamAnswerOption) => a.text).join(', ').trim() : answerValue);
    this.grade = answer.grade;
    this.comment = answer.gradeComment;
  }

}
