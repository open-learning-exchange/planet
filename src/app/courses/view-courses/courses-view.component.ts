import { Component, OnInit, OnDestroy } from '@angular/core';
import { ActivatedRoute, ActivatedRouteSnapshot, ParamMap, Router, RouterLink, RouterStateSnapshot } from '@angular/router';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { Observable, Subject, combineLatest, defer, of } from 'rxjs';
import { takeUntil, switchMap, take, filter, map, finalize, catchError, startWith, withLatestFrom } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass } from '@angular/common';
import {
  MatExpansionPanel,
  MatExpansionPanelHeader,
  MatExpansionPanelTitle,
  MatExpansionPanelDescription,
  MatExpansionPanelActionRow
} from '@angular/material/expansion';
import { MatDialog } from '@angular/material/dialog';

import { UserService } from '@shared/auth/user.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { ViewActionsComponent } from '@shared/ui/view-actions.component';
import { trackByIndex } from '@shared/tables/table.helpers';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { RatingService } from '@shared/ratings/rating.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';

import { CoursesService } from '../courses.service';
import { blockingStepIndex, openableResources, stepHasExam, stepLocked, stepProgress, surveyButtonText } from '../courses.utils';
import { SubmissionsService } from '../../submissions/submissions.service';
import { CoursesProgressBarComponent } from '../progress-courses/courses-progress-bar.component';
import { CoursesViewDetailComponent } from './courses-view-detail.component';
import { CoursesIconComponent, courseIcons } from '../courses-icon.component';
import { ResourcesMenuComponent } from '../../resources/view-resources/resources-menu.component';

@Component({
  templateUrl: './courses-view.component.html',
  styleUrls: ['courses-view.scss'],
  imports: [
    MatToolbar,
    MatIcon,
    MatIconButton,
    MatMenuTrigger,
    MatMenu,
    MatButton,
    CoursesProgressBarComponent,
    NgClass,
    CoursesViewDetailComponent,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatExpansionPanelDescription,
    CoursesIconComponent,
    PlanetMarkdownComponent,
    MatExpansionPanelActionRow,
    ResourcesMenuComponent,
    MatAnchor,
    RouterLink,
    MatMenuItem,
    PlanetLoadingSpinnerComponent,
    ViewActionsComponent
  ]
})
export class CoursesViewComponent implements OnInit, OnDestroy {

  onDestroy$ = new Subject<void>();
  courseDetail: any = { steps: [] };
  parent = this.route.snapshot.data.parent;
  isUserEnrolled = false;
  progress: any[] = [ { stepNum: 1 } ];
  fullView = 'on';
  currentView: string;
  courseId: string;
  canManage: boolean;
  isLoading: boolean;
  currentUser = this.userService.get();
  planetConfiguration = this.stateService.configuration;
  examText: 'retake' | 'take' = 'take';
  countActivity = true;
  readonly isMobile = this.deviceInfoService.isMobile;
  courseIcons = courseIcons;
  trackByFn = trackByIndex;
  constructor(
    private router: Router,
    private userService: UserService,
    private route: ActivatedRoute,
    private coursesService: CoursesService,
    private submissionsService: SubmissionsService,
    private stateService: StateService,
    private deviceInfoService: DeviceInfoService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService,
    private ratingService: RatingService
  ) {}

  ngOnInit() {
    this.isLoading = true;
    this.coursesService.courseUpdated$.pipe(
      switchMap(({ course, progress = [ { stepNum: 0 } ] }: { course: any, progress: any }) =>
        this.coursesService.libraryStepResources(course, this.parent).pipe(
          // Tags can load during the lookup, before courseDetail holds this course
          withLatestFrom(this.coursesService.courseTagsListener$(this.parent).pipe(
            filter(({ courseId }) => courseId === course._id),
            map(({ tags }) => tags),
            startWith(course.tags)
          )),
          map(([ library, tags ], reads) => ({ course, progress, library, tags, reread: reads > 0 }))
        )
      ),
      switchMap(({ course, progress, library, tags, reread }) => {
        const shown = reread ? this.courseDetail : course;
        // A new object, because course is the service's cache and the step page reads its steps
        this.courseDetail = {
          ...shown,
          tags,
          steps: course.steps.map((step, index) => {
            const { resources, unavailableResources } = openableResources(step, library);
            return {
              ...shown.steps[index],
              resources: resources.sort(this.coursesService.stepResourceSort),
              unavailableResources,
              progress: stepProgress(progress, index + 1)
            };
          })
        };
        this.isLoading = false;
        if (this.countActivity) {
          this.coursesService.courseActivity('visit', course);
          this.countActivity = false;
        }
        this.progress = progress;
        this.isUserEnrolled = this.checkMyCourses(course._id);
        this.canManage = this.coursesService.canManageCourse(this.courseDetail, { readOnly: this.parent });
        return combineLatest([
          // The local exams can hold another revision of the parent course's tests and surveys
          this.parent ? of([]) : this.stateService.getCouchState('exams', 'local'),
          this.getUngradedExamParentIds(course),
          this.getSurveyResponses(course)
        ]);
      }),
      takeUntil(this.onDestroy$)
    ).subscribe(([ exams, ungradedIds, surveyResponses ]: [ any[], Set<string>, any[] ]) => {
      const latestDoc = (doc) => doc && exams.find(exam => exam._id === doc._id) || doc;
      this.courseDetail.steps = this.courseDetail.steps.map(step => {
        const exam = latestDoc(step.exam);
        const survey = latestDoc(step.survey);
        return {
          ...step,
          exam,
          survey,
          requiresGrading: !!exam?._id && ungradedIds.has(`${exam._id}@${this.courseDetail._id}`),
          surveyText: survey && surveyButtonText(surveyResponses, `${survey._id}@${this.courseDetail._id}`, survey._rev)
        };
      });
    }, () => this.isLoading = false);
    this.coursesService.courseNotFound$.pipe(
      filter(courseId => courseId === this.courseId),
      takeUntil(this.onDestroy$)
    ).subscribe(() => this.router.navigate([ '../../' ], { relativeTo: this.route, replaceUrl: true }));
    this.coursesService.courseTagsListener$(this.parent).pipe(
      filter(({ courseId }) => courseId === this.courseDetail._id),
      takeUntil(this.onDestroy$)
    ).subscribe(({ tags }) => this.courseDetail = { ...this.courseDetail, tags });
    this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe((params: ParamMap) => {
      this.courseId = params.get('id');
      this.ratingService.resetRatingInteraction(this.courseId);
      this.countActivity = true;
      this.coursesService.requestCourse({ courseId: this.courseId, forceLatest: true, parent: this.parent });
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  private getUngradedExamParentIds(course: any): Observable<Set<string>> {
    const parentIds = course.steps
      .filter(step => step.exam?._id)
      .map(step => `${step.exam._id}@${course._id}`);
    if (this.parent || !this.isUserEnrolled || parentIds.length === 0) {
      return of(new Set<string>());
    }
    return this.submissionsService.getSubmissions(findDocuments(
      { type: 'exam', status: 'requires grading', 'user.name': this.userService.get().name, parentId: { $in: parentIds } },
      [ 'parentId' ]
    )).pipe(
      map((docs: any[]) => new Set(docs.map(doc => doc.parentId))),
      catchError(() => of(new Set<string>())),
      startWith(new Set<string>())
    );
  }

  private getSurveyResponses(course: any): Observable<any[]> {
    const parentIds = course.steps.filter(step => step.survey?._id).map(step => `${step.survey._id}@${course._id}`);
    if (this.parent || !this.isUserEnrolled || parentIds.length === 0) {
      return of([]);
    }
    return this.submissionsService.getSubmissions(findDocuments(
      { 'user.name': this.userService.get().name, parentId: { $in: parentIds } },
      [ 'parentId', 'parent._rev', 'status', 'answers' ]
    )).pipe(catchError(() => of([])), startWith([]));
  }

  setStepButtonStatus(step, stepNum, stepClickedNum = stepNum, getPrevious = true) {
    if (stepNum > 0 && getPrevious) {
      const previousStep = this.courseDetail.steps[stepNum - 1];
      this.setStepButtonStatus(previousStep, stepNum - 1, stepClickedNum, !stepHasExam(previousStep));
    }
    if (stepHasExam(step) && step.submission === undefined) {
      this.getStepSubmission(step).subscribe((submissionStatus: { examText, submission, attempts }) => {
        this.courseDetail.steps[stepNum] = { ...this.courseDetail.steps[stepNum], ...submissionStatus };
        this.setIsPreviousTestTaken(step, stepNum, stepClickedNum, submissionStatus.attempts);
      });
      return;
    }
    this.setIsPreviousTestTaken(step, stepNum, stepClickedNum, step.attempts);
  }

  getStepSubmission(step) {
    this.submissionsService.openSubmission({
      parentId: step.exam._id + '@' + this.courseDetail._id,
      parent: step.exam,
      user: this.userService.get(),
      type: 'exam' });
    return this.submissionsService.submissionUpdated$.pipe(
      filter(({ submission }) => submission.parent._id === step.exam._id),
      take(1)
    ).pipe(map(({ submission, attempts }) => ({
      examText: submission.answers.length > 0 ? 'continue' : attempts === 0 ? 'take' : 'retake',
      submission,
      attempts
    })));
  }

  setIsPreviousTestTaken(step, stepNum, stepClickedNum, attempts) {
    const stepClicked = this.courseDetail.steps[stepClickedNum];
    // A saved pass counts with no attempt here (another app saved it); a content step's visit pass doesn't
    const hasPassed = stepHasExam(step) && (this.progress || []).some(p => p.stepNum === stepNum + 1 && p.passed);
    const isTestTaken = attempts > 0 || hasPassed || (stepNum === 0 && !stepHasExam(step));
    stepClicked.isPreviousTestTaken = (stepNum !== stepClickedNum && isTestTaken) || stepClicked.isPreviousTestTaken;
  }

  isStepLocked(stepIndex: number): boolean {
    return !this.canManage && !this.parent && stepLocked(this.courseDetail.steps, this.progress, stepIndex);
  }

  viewStep() {
    const latestReached = (this.progress || []).reduce((stepNum: number, prog: any) =>
      prog.stepNum > stepNum ? prog.stepNum : stepNum, 1);
    const blocking = this.canManage || this.parent ? -1 : blockingStepIndex(this.courseDetail.steps, this.progress);
    const targetStep = blocking > -1 ? Math.min(latestReached, blocking + 1) : latestReached;
    this.router.navigate([ './step/' + targetStep ], { relativeTo: this.route });
  }

  goToSurvey(stepNum, preview = false) {
    this.router.navigate(
      [ `./step/${stepNum + 1}/exam`, { questionNum: 1, type: 'survey', preview, examId: this.courseDetail.steps[stepNum].survey._id } ],
      { relativeTo: this.route }
    );
  }

  goToExam(step, stepIndex, preview = false) {
    const questionNum = (this.submissionsService.nextQuestion(step.submission, step.submission.answers.length - 1, 'passed') + 1) || 1;
    const stepNum = stepIndex + 1;
    this.router.navigate(
      [
        `./step/${stepNum}/exam`,
        { id: this.courseId, stepNum, questionNum, type: 'exam', preview, examId: this.courseDetail.steps[stepIndex].exam._id }
      ],
      { relativeTo: this.route }
    );
  }

  previewButtonClick(step: any, stepNum: any, previewTrigger: MatMenuTrigger): void {
    const stepType = this.coursesService.stepHasExamSurveyBoth(step);
    if (stepType === 'both' || stepType === undefined) {
      return;
    }
    previewTrigger.closeMenu();
    if (stepType === 'exam') {
      this.goToExam(step, stepNum, true);
    }
    if (stepType === 'survey') {
      this.goToSurvey(stepNum, true);
    }
  }

  checkMyCourses(courseId: string) {
    return this.userService.shelf.courseIds.includes(courseId);
  }

  courseToggle(courseId, type) {
    const courseTitle = this.courseDetail.courseTitle;
    if (type === 'resign') {
      const dialogRef = this.dialog.open(DialogsPromptComponent, {
        data: {
          changeType: 'leave',
          type: 'course',
          displayName: courseTitle,
          okClick: {
            request: defer(() => this.coursesService.courseResignAdmission(courseId, type, courseTitle)),
            onNext: () => {
              this.isUserEnrolled = false;
              dialogRef.close();
            },
            onError: () => dialogRef.close()
          }
        }
      });
      return;
    }
    this.dialogsLoadingService.start();
    this.coursesService.courseResignAdmission(courseId, type, courseTitle).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.isUserEnrolled = true;
    }, (error) => ((error)));
  }

  toggleFullView(type) {
    this.currentView = type;
    this.fullView = this.fullView === 'on' ? 'off' : 'on';
  }

  updateCourse() {
    this.router.navigate([ 'update' ], { relativeTo: this.route });
  }
  /**
   * If returnState is set in history, it will navigate to that page.(teams/enterprises)
   * Returns routing to previous parent page on Courses
   */
  goBack() {
    const returnState = history.state?.returnState;
    if (returnState) {
      this.router.navigate([ `${returnState.route}` ]);
      return;
    }
    this.router.navigate([ '../../' ], { relativeTo: this.route });
  }

  canDeactivate(
    currentRoute?: ActivatedRouteSnapshot,
    currentState?: RouterStateSnapshot,
    nextState?: RouterStateSnapshot
  ): Observable<boolean> | boolean {
    if (this.parent || this.canManage || this.isOwnRoute(nextState?.url)) {
      return true;
    }
    return this.ratingService.promptRating(this.courseDetail, 'course');
  }

  // By segments because step links are absolute even under myCourses, and progress/enrolled are siblings of view
  private isOwnRoute(url = '') {
    const segments = this.router.parseUrl(url).root.children.primary?.segments.map(({ path }) => path) || [];
    const [ first, second, resourceId ] = segments;
    if (first === 'resources' && second === 'view') {
      return this.courseDetail.steps.some(step => step.resources.some(resource => resource._id === resourceId));
    }
    return segments.some((segment, index) =>
      [ 'view', 'progress', 'enrolled' ].includes(segment) && segments[index + 1] === this.courseDetail._id
    );
  }

}
