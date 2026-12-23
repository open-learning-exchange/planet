import { SimpleChange } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ExamsTakeWidgetComponent } from './exams-take/exams-take-widget.component';
import { ExamsViewComponent } from './exams-view.component';

describe('ExamsViewComponent', () => {
  let couchService: any;
  let submissionsService: any;
  let planetMessageService: any;
  let router: any;
  let route: any;
  let component: ExamsViewComponent;
  let dialogsLoadingService: any;
  let dialog: any;
  let location: any;
  let coursesService: any;

  const paramMapOf = (params: any) => ({
    get: (key: string) => (params[key] !== undefined ? params[key] : null),
    has: (key: string) => params[key] !== undefined
  });

  const createComponent = (params: any = {}) => {
    route = {
      snapshot: { data: { newUser: true }, params, paramMap: paramMapOf(params), url: [] }
    };
    return new ExamsViewComponent(
      router,
      route,
      coursesService,
      submissionsService,
      { get: vi.fn().mockReturnValue({ name: 'user' }) } as any,
      couchService,
      planetMessageService,
      dialog,
      dialogsLoadingService,
      new FormBuilder(),
      location,
      {} as any,
      { isMobile: () => false } as any
    );
  };

  beforeEach(() => {
    coursesService = {
      courseUpdated$: new Subject(),
      requestCourse: vi.fn(),
      canManageCourse: vi.fn().mockReturnValue(false)
    };
    couchService = {
      get: vi.fn((path: string) => of(
        path.startsWith('teams/') ?
          { _id: 'team-1', name: 'Team One', type: 'team' } :
          { _id: 'survey-1', name: 'Survey 1', type: 'surveys', questions: [ { body: 'Q1' } ] }
      ))
    };
    submissionsService = {
      openSubmission: vi.fn(), startNewSubmission: vi.fn(), attemptedTests: vi.fn().mockReturnValue(of(new Set()))
    };
    planetMessageService = { showAlert: vi.fn() };
    dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    dialog = { open: vi.fn().mockReturnValue({ afterClosed: () => of(false) }) };
    location = { replaceState: vi.fn() };
    router = {
      navigate: vi.fn(), createUrlTree: vi.fn(), url: '/surveys/dispense',
      currentNavigation: vi.fn(), serializeUrl: vi.fn(url => url)
    };
  });

  describe('course prerequisites', () => {
    const course = {
      _id: 'course-1',
      steps: [
        { exam: { _id: 'exam-1', questions: [ {} ] }, passingRequired: true },
        { stepTitle: 'Step 2', exam: { _id: 'exam-2' }, survey: { _id: 'survey-2' } }
      ]
    };

    it.each([ 'exam', 'survey' ])('redirects a direct %s route when a prerequisite is unpassed', (type) => {
      const params = { id: course._id, stepNum: '2', questionNum: '1', type, examId: `${type}-2` };
      component = createComponent(params);
      component.setCourseListener();
      component.setExam(paramMapOf(params));

      coursesService.courseUpdated$.next({ course, progress: [] });

      expect(router.navigate).toHaveBeenCalledWith([ '/courses/view', course._id, 'step', 1 ], { replaceUrl: true });
      expect(couchService.get).not.toHaveBeenCalled();
      expect(submissionsService.openSubmission).not.toHaveBeenCalled();
      expect(component.isInternalNavigation).toBe(true);
      component.ngOnDestroy();
    });

    it.each([ 'exam', 'survey' ])('redirects a direct %s route past a test that was never attempted', (type) => {
      const optional = { ...course, steps: [ { ...course.steps[0], passingRequired: false }, course.steps[1] ] };
      const params = { id: course._id, stepNum: '2', questionNum: '1', type, examId: `${type}-2` };
      component = createComponent(params);
      component.setCourseListener();
      component.setExam(paramMapOf(params));

      coursesService.courseUpdated$.next({ course: optional, progress: [] });
      expect(router.navigate).toHaveBeenCalledWith([ '/courses/view', course._id, 'step', 1 ], { replaceUrl: true });

      router.navigate.mockClear();
      submissionsService.attemptedTests.mockReturnValue(of(new Set([ 'exam-1@course-1' ])));
      coursesService.courseUpdated$.next({ course: optional, progress: [] });
      expect(router.navigate).not.toHaveBeenCalled();
      component.ngOnDestroy();
    });

    it('drops a test still loading when newer course data arrives', () => {
      const params = { id: course._id, stepNum: '1', questionNum: '1', type: 'exam', examId: 'exam-1' };
      const oldExam$ = new Subject<any>();
      component = createComponent(params);
      const setTakingExam = vi.spyOn(component, 'setTakingExam').mockImplementation(() => {});
      component.setCourseListener();
      component.setExam(paramMapOf(params));
      couchService.get.mockReturnValueOnce(oldExam$);
      coursesService.courseUpdated$.next({ course, progress: [] });

      submissionsService.attemptedTests.mockReturnValue(new Subject());
      coursesService.courseUpdated$.next({ course, progress: [] });
      oldExam$.next({ _id: 'exam-1' });
      oldExam$.complete();

      expect(setTakingExam).not.toHaveBeenCalled();
      component.ngOnDestroy();
    });

    it.each([ 'exam', 'survey' ])('opens a direct %s route after the prerequisite is passed', (type) => {
      const params = { id: course._id, stepNum: '2', questionNum: '1', type, examId: `${type}-2` };
      component = createComponent(params);
      component.setCourseListener();
      component.setExam(paramMapOf(params));

      coursesService.courseUpdated$.next({ course, progress: [ { stepNum: 1, passed: true } ] });

      expect(router.navigate).not.toHaveBeenCalled();
      expect(couchService.get).toHaveBeenCalledWith(`exams/${type}-2`);
      expect(submissionsService.openSubmission).toHaveBeenCalledWith(expect.objectContaining({ type }));
      component.ngOnDestroy();
    });
  });

  it('opens a survey for recording without creating a submission first', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1', surveyTeamId: 'team-1' };
    component = createComponent(params);

    component.setExam(paramMapOf(params));

    expect(couchService.get).toHaveBeenCalledWith('exams/survey-1');
    expect(couchService.get).toHaveBeenCalledWith('teams/team-1');
    expect(submissionsService.startNewSubmission).toHaveBeenCalledWith({
      parentId: 'survey-1',
      parent: expect.objectContaining({ _id: 'survey-1' }),
      user: {},
      type: 'survey',
      team: { _id: 'team-1', name: 'Team One', type: 'team' }
    });
    expect(component.title).toBe('Survey 1');
  });

  it('records a survey with no team when none is in the route', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1' };
    component = createComponent(params);

    component.setExam(paramMapOf(params));

    expect(couchService.get).toHaveBeenCalledTimes(1);
    expect(submissionsService.startNewSubmission).toHaveBeenCalledWith(expect.objectContaining({ team: undefined }));
  });

  it('alerts and leaves when the survey cannot be opened', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1' };
    component = createComponent(params);
    couchService.get.mockReturnValue(throwError(() => new Error('failed')));

    component.setExam(paramMapOf(params));

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('There was a problem recording the survey.');
    expect(submissionsService.startNewSubmission).not.toHaveBeenCalled();
  });

  it.each([
    [ 'loads', (survey$: Subject<any>) => survey$.next({ _id: 'survey-1', name: 'Survey 1', questions: [ { body: 'Q1' } ] }) ],
    [ 'fails', (survey$: Subject<any>) => survey$.error(new Error('failed')) ]
  ])('ignores a survey that %s after the component is destroyed', (_, settle) => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1' };
    const survey$ = new Subject<any>();
    component = createComponent(params);
    couchService.get.mockReturnValue(survey$);

    component.setExam(paramMapOf(params));
    component.ngOnDestroy();
    settle(survey$);
    survey$.complete();

    expect(submissionsService.startNewSubmission).not.toHaveBeenCalled();
    expect(planetMessageService.showAlert).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('adds the submission ID to Q1 history before advancing to Q2', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: 1 };
    component = createComponent(params);
    component.questionNum = 1;
    component.submissionId = 'response-1';
    const q1Url = '/surveys/dispense;surveyId=survey-1;questionNum=1;submissionId=response-1;status=pending';
    router.createUrlTree.mockReturnValue(q1Url);

    component.moveQuestion(1);

    expect(location.replaceState).toHaveBeenCalledWith(q1Url, '', history.state);
    expect(router.navigate).toHaveBeenCalledWith([
      expect.objectContaining({ questionNum: 2, submissionId: 'response-1', status: 'pending' })
    ], { relativeTo: route, queryParamsHandling: 'preserve' });
    expect(location.replaceState.mock.invocationCallOrder[0]).toBeLessThan(router.navigate.mock.invocationCallOrder[0]);
  });

  it('moves to the question picked from the list', () => {
    component = createComponent({ submissionId: 'response-1', status: 'pending', mode: 'take', questionNum: '2' });
    component.questionNum = 2;

    component.selectQuestion(4);

    expect(router.navigate).toHaveBeenCalledWith([ expect.objectContaining({ questionNum: 5 }) ], expect.anything());
  });

  it('saves a changed answer before moving to the question picked from the list', () => {
    component = createComponent({ submissionId: 'response-1', status: 'pending', mode: 'take', questionNum: '2' });
    submissionsService.submitAnswer = vi.fn().mockReturnValue(of({}));
    submissionsService.submission = { status: 'pending' };
    component.questionNum = 2;
    component.maxQuestions = 5;
    component.question = { body: 'Q2', type: 'input', correctChoice: [], marks: 1, choices: [] };
    component.answer.setValue('Six people');

    component.selectQuestion(4);

    expect(submissionsService.submitAnswer).toHaveBeenCalledWith('Six people', undefined, 1, false);
    expect(submissionsService.submitAnswer.mock.invocationCallOrder[0]).toBeLessThan(router.navigate.mock.invocationCallOrder[0]);
  });

  it('saves a first multiple choice answer before moving, and never lets taking jump past the first unanswered question', () => {
    component = createComponent({ submissionId: 'response-1', status: 'pending', mode: 'take', questionNum: '2' });
    submissionsService.submitAnswer = vi.fn().mockReturnValue(of({}));
    submissionsService.submission = { status: 'pending' };
    component.questionNum = 2;
    component.maxQuestions = 5;
    component.unansweredQuestions = [ 2, 3, 4, 5 ];
    component.question = { body: 'Q2', type: 'selectMultiple', correctChoice: [], marks: 1, choices: [ { id: 'a', text: 'A' } ] };
    component.answer.setValue([ { id: 'a', text: 'A' } ]);

    expect(component.lastPickable).toBe(1);
    component.selectQuestion(0);

    expect(submissionsService.submitAnswer).toHaveBeenCalledWith([ { id: 'a', text: 'A' } ], undefined, 1, false);
  });

  it('saves a changed grade before moving to the question picked from the list', () => {
    component = createComponent({ submissionId: 'test-1', status: 'requires grading', mode: 'grade', questionNum: '1' });
    submissionsService.submitGrade = vi.fn().mockReturnValue(of({ nextQuestion: 1 }));
    submissionsService.submission = { status: 'requires grading' };
    component.mode = 'grade';
    component.questionNum = 1;
    component.maxQuestions = 3;
    component.currentSubmission = { answers: [ { value: 'Six' } ] };
    component.grade = 1;
    component.comment = 'Right';

    component.selectQuestion(2);

    expect(submissionsService.submitGrade).toHaveBeenCalledWith(1, 0, 'Right');
    expect(router.navigate).toHaveBeenCalledWith([ expect.objectContaining({ questionNum: 3 }) ], expect.anything());
  });

  it('stays in grading when a changed grade on a complete submission is saved from a pick', () => {
    component = createComponent({ submissionId: 'test-1', status: 'complete', mode: 'grade', questionNum: '1' });
    submissionsService.submitGrade = vi.fn().mockReturnValue(of({ nextQuestion: -1 }));
    submissionsService.submission = { status: 'complete' };
    component.mode = 'grade';
    component.questionNum = 1;
    component.maxQuestions = 3;
    component.currentSubmission = { answers: [ { value: 'Six', grade: 0 } ] };
    component.grade = 1;

    component.selectQuestion(2);

    expect(router.navigate).toHaveBeenCalledWith([ expect.objectContaining({ questionNum: 3 }) ], expect.anything());
  });

  it('opens the next response in the order handed over from the results and passes that order on', () => {
    component = createComponent({ submissionId: 'b', status: 'complete', mode: 'view', questionNum: '1' });
    router.navigate.mockResolvedValue(true);
    component.responseIds = [ 'a', 'b', 'c' ];
    component.submissionId = 'b';

    component.openResponse(1);

    expect(router.navigate).toHaveBeenCalledWith(
      [ expect.objectContaining({ submissionId: 'c' }) ],
      expect.objectContaining({ state: { responseIds: [ 'a', 'b', 'c' ] } })
    );
  });

  it('returns to the survey results with their filter query', () => {
    component = createComponent({ submissionId: 'response-1', status: 'complete', mode: 'view', questionNum: '2' });
    component.mode = 'view';

    component.goBack();

    expect(router.navigate).toHaveBeenCalledWith([ '../', { type: 'survey' } ], { relativeTo: route, queryParamsHandling: 'preserve' });
  });

  it('opens the saved response when Q1 is reloaded with its submission ID', () => {
    const params = { surveyId: 'survey-1', submissionId: 'response-1', status: 'pending', mode: 'take', questionNum: '1' };
    component = createComponent(params);

    component.setExam(paramMapOf(params));

    expect(submissionsService.openSubmission).toHaveBeenCalledWith({ submissionId: 'response-1', status: 'pending' });
    expect(submissionsService.startNewSubmission).not.toHaveBeenCalled();
  });

  it('starts a fresh recording when Record is clicked again for the same survey', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1' };
    component = createComponent(params);
    submissionsService.submission = {
      _id: 'old-response', parentId: 'survey-1', status: 'pending',
      parent: { name: 'Survey 1', questions: [ { body: 'Q1' } ] }
    };

    component.setExam(paramMapOf(params));

    expect(submissionsService.startNewSubmission).toHaveBeenCalledOnce();
    expect(submissionsService.openSubmission).not.toHaveBeenCalled();
  });

  it('uses the carried Nation survey when it is unavailable locally', () => {
    const params = { surveyId: 'nation-survey', mode: 'take', questionNum: '1' };
    const survey = { _id: 'nation-survey', name: 'Nation survey', questions: [ { body: 'Q1' } ] };
    component = createComponent(params);
    couchService.get.mockReturnValue(throwError({ status: 404 }));
    router.currentNavigation.mockReturnValue({ extras: { state: { recordingSurvey: survey } } });

    component.setExam(paramMapOf(params));

    expect(submissionsService.startNewSubmission).toHaveBeenCalledWith(expect.objectContaining({ parent: survey }));
    expect(planetMessageService.showAlert).not.toHaveBeenCalled();
  });

  it('loads a Nation survey from a saved submission when the route has no snapshot', () => {
    const params = { surveyId: 'nation-survey', mode: 'take', questionNum: '1' };
    const survey = { _id: 'nation-survey', name: 'Nation survey', questions: [ { body: 'Q1' } ] };
    component = createComponent(params);
    couchService.get.mockReturnValue(throwError({ status: 404 }));
    couchService.post = vi.fn().mockReturnValue(of({ docs: [ { parent: survey } ] }));

    component.setExam(paramMapOf(params));

    expect(couchService.post).toHaveBeenCalledWith('submissions/_find', { selector: { parentId: 'nation-survey' }, limit: 1 });
    expect(submissionsService.startNewSubmission).toHaveBeenCalledWith(expect.objectContaining({ parent: survey }));
  });

  const wellAndBlankOther = [ { id: 'a', text: 'Well' }, { id: 'other', text: '', isOther: true } ];

  it('shows a response\'s answers as text and ticks only the answered questions', () => {
    component = createComponent();
    component.mode = 'view';
    component.questionNum = 2;
    submissionsService.submissionUpdated$ = new Subject();
    submissionsService.submissionName = vi.fn();
    component.setSubmissionListener();

    submissionsService.submissionUpdated$.next({ submission: {
      user: {}, parent: { questions: [ {}, {}, {}, {} ] },
      answers: [ { value: [], passed: true }, { value: [ 'Well', 'Tap' ], passed: true }, { value: wellAndBlankOther, passed: true } ]
    } });

    expect(component.answeredQuestions).toEqual([ false, true, true, false ]);
    expect(component.answer.value).toBe('Well, Tap');
  });

  it('leaves an unanswered survey without promising a save', () => {
    component = createComponent({ surveyId: 'survey-1' });
    component.examType = 'survey';
    component.question = { correctChoice: '' } as any;

    expect(component.canDeactivate()).toBe(true);
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('warns before dropping ticked choices when their Other is still blank', () => {
    component = createComponent({ surveyId: 'survey-1' });
    component.examType = 'survey';
    component.question = { correctChoice: '' } as any;
    component.answer.setValue(wellAndBlankOther);

    component.canDeactivate();

    expect(dialog.open.mock.calls[0][1].data.extraMessage).toBe('Your current answer will not be saved.');
  });

  it('describes whether the current answer will be saved on exit', () => {
    component = createComponent({ surveyId: 'survey-1' });
    component.examType = 'survey';
    component.question = { correctChoice: '' } as any;
    component.answer.setValue('4');

    component.canDeactivate();
    expect(dialog.open.mock.calls[0][1].data.extraMessage).toBe('Your current answer will not be saved.');

    component = createComponent();
    component.examType = 'exam';
    component.question = { correctChoice: '' } as any;
    component.answer.setValue('4');
    component.canDeactivate();
    expect(dialog.open.mock.calls[1][1].data.extraMessage).toBe('Your answer will be saved.');
  });

  it('does not create a one-question survey response when leaving without finishing', async () => {
    component = createComponent({ surveyId: 'survey-1' });
    component.examType = 'survey';
    component.question = { correctChoice: '' } as any;
    component.questionNum = 1;
    component.answer.setValue('9');
    dialog.open.mockReturnValue({ afterClosed: () => of(true) });
    submissionsService.submitAnswer = vi.fn();

    expect(await (component.canDeactivate() as any).toPromise()).toBe(true);
    expect(submissionsService.submitAnswer).not.toHaveBeenCalled();
  });

  it('warns before leaving a saved recording from an unanswered question', () => {
    component = createComponent({ surveyId: 'survey-1', submissionId: 'response-1' });
    component.examType = 'survey';
    component.submissionId = 'response-1';
    component.question = { correctChoice: '' } as any;

    component.canDeactivate();

    expect(dialog.open.mock.calls[0][1].data.extraMessage).toBe(
      'You cannot continue this response from the survey list after leaving.'
    );
  });

  it('keeps the leave prompt for an exam with no current answer', () => {
    component = createComponent();
    component.examType = 'exam';
    component.question = { correctChoice: '' } as any;

    component.canDeactivate();

    expect(dialog.open).toHaveBeenCalledOnce();
    expect(dialog.open.mock.calls[0][1].data.extraMessage).toBeUndefined();
  });

  it.each([ 'nextQuestion', 'nextFromFrame' ])('reports a failed first save from %s', action => {
    component = createComponent();
    component.question = { correctChoice: '' } as any;
    component.questionNum = 1;
    component.maxQuestions = 2;
    submissionsService.submission = { status: 'pending' };
    submissionsService.submitAnswer = vi.fn().mockReturnValue(throwError(() => new Error('save failed')));

    component[action]();

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('Your answer could not be saved');
    expect(dialogsLoadingService.stop).toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('adds the submission to the url once the first answer has created it', () => {
    const params = { surveyId: 'survey-1', mode: 'take', questionNum: '1' };
    component = createComponent(params);

    expect(component.questionRouteParams()).toEqual(params);

    component.submissionId = 'submission-1';

    expect(component.questionRouteParams()).toEqual({ ...params, submissionId: 'submission-1', status: 'pending' });
  });

  it('clears multiple-choice selections after an incorrect try so the second try can pass', () => {
    const choiceA = { id: 'a', text: 'A' };
    const choiceB = { id: 'b', text: 'B' };
    const question = { body: 'Q1', type: 'selectMultiple', choices: [ choiceA, choiceB ], correctChoice: [ 'a', 'b' ] } as any;
    component = createComponent();
    component.question = question;
    component.questionNum = 1;
    component.maxQuestions = 2;
    submissionsService.submission = { status: 'pending' };
    submissionsService.submitAnswer = vi.fn().mockReturnValue(of({ nextQuestion: 0 }));

    const widget = new ExamsTakeWidgetComponent();
    widget.question = question;
    widget.answer = component.answer;
    widget.ngOnChanges({
      question: new SimpleChange(null, question, true),
      answer: new SimpleChange(null, component.answer, true)
    });

    widget.toggleMultipleOption(choiceA);
    component.nextQuestion();

    expect(component.statusMessage).toBe('incorrect');
    expect(component.answer.value).toBeNull();
    expect(widget.checkboxState).toEqual({});

    widget.toggleMultipleOption(choiceA);
    widget.toggleMultipleOption(choiceB);
    submissionsService.submitAnswer.mockReturnValue(of({ nextQuestion: 1 }));
    component.nextQuestion();

    expect(submissionsService.submitAnswer).toHaveBeenLastCalledWith([ choiceA, choiceB ], true, 0, false);
    expect(router.navigate).toHaveBeenCalled();
  });

  it('keeps the url unchanged for a submission opened directly', () => {
    const params = { submissionId: 'submission-1', mode: 'take', questionNum: '1' };
    component = createComponent(params);
    component.submissionId = 'submission-1';

    expect(component.questionRouteParams()).toEqual(params);
  });

  it('keeps a complete response complete when the manager route passes its survey id down', () => {
    const params = {
      surveyId: 'survey-1', type: 'survey', submissionId: 'submission-1', status: 'complete', mode: 'view', questionNum: '1'
    };
    component = createComponent(params);
    component.submissionId = 'submission-1';

    expect(component.questionRouteParams()).toEqual(params);
  });
});
