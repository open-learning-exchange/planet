import { vi } from 'vitest';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { convertToParamMap } from '@angular/router';

import { findDocuments } from '@shared/database/mango-queries';

import { SubmissionsComponent, surveyResultFields } from './submissions.component';

describe('SubmissionsComponent', () => {
  const createComponent = () => new SubmissionsComponent(
    {} as any,
    { snapshot: { paramMap: { get: vi.fn().mockReturnValue(null) } } } as any,
    {} as any,
    {} as any,
    {} as any,
    { configuration: {} } as any,
    { start: vi.fn() } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any
  );

  it('loads a survey sent by the parent planet from the copy its responses carry', () => {
    const sentSurvey = { _id: 'nation-survey', name: 'Nation survey', questions: [ { body: 'Q1', type: 'input' } ] };
    const couchService = {
      get: vi.fn().mockReturnValue(throwError(() => ({ status: 404 }))),
      post: vi.fn().mockReturnValue(of({ docs: [ { parent: sentSurvey } ] }))
    };
    const component = new SubmissionsComponent(
      {} as any, { snapshot: { paramMap: convertToParamMap({ surveyId: 'nation-survey' }) } } as any, {} as any, {} as any,
      {} as any, { configuration: {} } as any, { start: vi.fn() } as any, couchService as any, {} as any, {} as any, {} as any,
      {} as any, {} as any, {} as any
    );

    (component as any).loadSurvey();

    expect(couchService.post).toHaveBeenCalledWith(
      'submissions/_find', findDocuments({ 'parent._id': 'nation-survey' }, [ 'parent' ], 0, 1)
    );
    expect(component.survey).toEqual(sentSurvey);
  });

  it('keeps the search input synchronized with the table filter', () => {
    const component = createComponent();

    component.applyFilter('learner name');

    expect(component.searchValue).toBe('learner name');
    expect(component.submissions.filter).toBe('learner name');
  });

  it('shows no chip for the default status, and clearing restores the defaults', () => {
    const component = createComponent();
    component.onFilterChange('survey', 'type');
    component.applyFilter('learner name');

    component.resetFilter();

    expect(component.filter.type).toBe('exam');
    expect(component.filter.status).toBe('requires grading');
    expect(component.activeFilters).toEqual([]);
    expect(component.searchValue).toBe('');
  });

  it('searches the test or survey name and who submitted it', () => {
    const component = createComponent();
    component.setupTable();
    component.onFilterChange('survey', 'type');
    component.submissions.data = [
      { _id: 'ann', type: 'survey', parent: { name: 'Water survey' }, submittedBy: 'Ann Collector' },
      { _id: 'bo', type: 'survey', parent: { name: 'Health survey' }, submittedBy: 'Bo' }
    ];

    component.applyFilter('ann');
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'ann' ]);

    component.applyFilter('health');
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'bo' ]);
  });

  it('narrows survey responses to the submitted dates, end day included, and to one team', () => {
    const component = createComponent();
    component.setupTable();
    component.onFilterChange('survey', 'type');
    const submitted = (id: string, date: Date, team: object) => (
      { _id: id, type: 'survey', parent: { name: 'Survey' }, lastUpdateTime: date.getTime(), ...team }
    );
    component.submissions.data = [
      submitted('before', new Date(2026, 10, 9, 23, 59), { team: { _id: 'team-a' } }),
      submitted('first-day', new Date(2026, 10, 10, 0, 0), { team: { _id: 'team-a' } }),
      submitted('last-day', new Date(2026, 10, 20, 23, 59), { parent: { name: 'Survey', teamId: 'team-b' } }),
      submitted('after', new Date(2026, 10, 21, 0, 0), { team: { _id: 'team-a' } })
    ];

    component.setSurveyFilter({ from: new Date(2026, 10, 10), to: new Date(2026, 10, 20) });
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'first-day', 'last-day' ]);

    component.setSurveyFilter({ teamId: 'team-b' });
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'last-day' ]);
  });

  const createResultsComponent = (queryParamMap = new BehaviorSubject(convertToParamMap({}))) => new SubmissionsComponent(
    { navigate: vi.fn() } as any,
    {
      snapshot: { paramMap: { get: (key: string) => ({ surveyId: 'survey-1' })[key] ?? null }, data: {} },
      queryParamMap
    } as any,
    { submissionsUpdated$: new Subject(), updateSubmissions: vi.fn(), questionTitle: () => '', shortQuestionTitle: () => '1: Age?' } as any,
    {} as any,
    { requestCourses: vi.fn(), coursesListener$: () => new Subject() } as any,
    { configuration: {} } as any,
    { start: vi.fn() } as any,
    { get: () => new Subject(), findAll: () => new Subject() } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any
  );

  it('brings every survey response back when the results page clears its filters', () => {
    const component = createResultsComponent();
    component.ngOnInit();
    component.submissions.data = [
      { _id: 'early', type: 'survey', status: 'complete', parent: { name: 'Survey' }, lastUpdateTime: new Date(2026, 10, 1).getTime() },
      { _id: 'late', type: 'survey', status: 'complete', parent: { name: 'Survey' }, lastUpdateTime: new Date(2026, 10, 20).getTime() }
    ];

    component.setSurveyFilter({ from: new Date(2026, 10, 10) });
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'late' ]);

    component.resetFilter();
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'early', 'late' ]);
    expect(component.activeFilters).toEqual([]);
  });

  it('still knows a response is a collector\'s when the filters leave out the others', () => {
    const component = createResultsComponent();
    const updated = new Subject<any[]>();
    const courses = new Subject<any[]>();
    Object.assign((component as any).submissionsService, { submissionsUpdated$: updated, submissionName: ({ name }) => name });
    (component as any).coursesService.coursesListener$ = () => courses;
    (component as any).dialogsLoadingService.stop = vi.fn();
    const response = (name: string, day: number) => ({
      user: { name }, source: 'planet', type: 'survey', status: 'complete', parent: { name: 'Survey' },
      lastUpdateTime: new Date(2026, 10, day).getTime()
    });

    component.ngOnInit();
    updated.next([ response('collector', 10), response('collector', 20), response('member', 20) ]);
    courses.next([]);
    component.setSurveyFilter({ from: new Date(2026, 10, 15), to: null });

    expect(component.submissions.filteredData.map(({ user, isCollected }: any) => [ user.name, isCollected ]))
      .toEqual([ [ 'collector', true ], [ 'member', false ] ]);
  });

  it('hands a response the results in their filtered and sorted order for next and previous', () => {
    const component = createResultsComponent();
    const router = (component as any).router;
    component.ngOnInit();
    const response = (id: string, day: number) =>
      ({ _id: id, type: 'survey', status: 'complete', parent: { name: 'Survey' }, lastUpdateTime: new Date(2026, 10, day).getTime() });
    component.submissions.data = [ response('late', 20), response('early', 1), response('middle', 15) ];
    component.setSurveyFilter({ from: new Date(2026, 10, 10) });
    component.submissions.sort =
      { active: 'lastUpdateTime', direction: 'asc', sortChange: new Subject(), initialized: new Subject() } as any;
    router.navigate.mockClear();

    component.submissionAction(component.submissions.filteredData[0]);

    expect(router.navigate).toHaveBeenCalledWith(
      [ './exam', expect.objectContaining({ submissionId: 'late', mode: 'view' }) ],
      expect.objectContaining({ state: { responseIds: [ 'middle', 'late' ] } })
    );
  });

  it('searches survey results by who submitted, not the survey name every response shares', () => {
    const component = createResultsComponent();
    component.ngOnInit();
    component.submissions.data = [
      { _id: 'ann', type: 'survey', status: 'complete', parent: { name: 'Annual survey' }, submittedBy: 'Ann' },
      { _id: 'bo', type: 'survey', status: 'complete', parent: { name: 'Annual survey' }, submittedBy: 'Bo' }
    ];

    component.applyFilter('ann');

    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'ann' ]);
  });

  it('loads the owner view with every copy and only the fields the results page reads', () => {
    const component = createResultsComponent();
    component.ngOnInit();

    expect((component as any).submissionsService.updateSubmissions)
      .toHaveBeenCalledWith({ surveyId: 'survey-1', type: 'survey', fields: surveyResultFields });
  });

  it('follows the results filter in the url and writes changes back in place', () => {
    const query = new BehaviorSubject(convertToParamMap({ from: '2026-11-10', to: '2026-11-20', team: 'team-a' }));
    const component = createResultsComponent(query);
    const router = (component as any).router;
    component.ngOnInit();

    expect(component.surveyFilter).toEqual({ from: new Date(2026, 10, 10), to: new Date(2026, 10, 20), teamId: 'team-a' });

    query.next(convertToParamMap({ from: '2026-1', team: 'team-b' }));
    expect(component.surveyFilter).toEqual({ from: null, to: null, teamId: 'team-b' });
    expect(router.navigate).not.toHaveBeenCalled();

    component.setSurveyFilter({ from: new Date(2026, 10, 10), teamId: '' });
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: { view: null, from: '2026-11-10', to: null, team: null, compare: null, answer: [] },
      replaceUrl: true
    }));

    component.submissionAction({ _id: 'response-1', type: 'survey', status: 'complete' });
    expect(router.navigate).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ queryParamsHandling: 'preserve' }));
  });

  it('opens survey results on the overview, and keeps another chosen view in the url', () => {
    const query = new BehaviorSubject(convertToParamMap({}));
    const component = createResultsComponent(query);
    component.ngOnInit();
    expect(component.surveyView).toBe('overview');

    component.showSurveyView('responses');
    expect((component as any).router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ view: 'responses' })
    }));

    query.next(convertToParamMap({ view: 'charts' }));
    expect(component.surveyView).toBe('charts');
  });

  it('narrows survey responses to answers from the url, however each app saved them, skipping answers the survey no longer has', () => {
    const survey = {
      questions: [
        { type: 'input', body: 'Name?' },
        { type: 'select', body: 'Phone?', hasOtherOption: true, choices: [ { id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' } ] },
        { type: 'selectMultiple', body: 'Water?', choices: [ { id: 'well', text: 'Well' }, { id: 'river', text: 'River' } ] }
      ]
    };
    const response = (id: string, phone: any, water: any[]) => ({
      _id: id, type: 'survey', status: 'complete', parent: { name: 'Survey' }, answers: [ id, phone, water ].map(value => ({ value }))
    });
    const query = new BehaviorSubject(convertToParamMap({ answer: [ '1:gone', '2:no', '2:deleted', '3:river' ] }));
    const component = createResultsComponent(query);
    const router = (component as any).router;
    (component as any).couchService.get = () => of(survey);
    component.ngOnInit();
    component.submissions.data = [
      response('planet', { id: 'no', text: 'No' }, [ { id: 'river', text: 'River' } ]),
      response('lite', { id: 'no', text: 'No (es)' }, [ { id: 'well', text: 'Well' }, { id: 'river', text: 'River' } ]),
      response('myplanet', 'No', [ { id: 'river', text: 'River' } ]),
      response('typed-other', 'A neighbour\'s phone', [ { id: 'river', text: 'River' } ]),
      response('yes', { id: 'yes', text: 'Yes' }, [ { id: 'river', text: 'River' } ]),
      response('well-only', { id: 'no', text: 'No' }, [ { id: 'well', text: 'Well' } ])
    ];

    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'planet', 'lite', 'myplanet' ]);
    expect(component.activeFilters.map(filter => filter.label)).toEqual([ 'Q2: No', 'Q3: River' ]);
    component.setSurveyFilter({});
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ answer: [ '2:no', '3:river' ] })
    }));

    component.setAnswerFilter(1, [ 'no', 'other' ]);
    expect(component.submissions.filteredData.map((s: any) => s._id)).toEqual([ 'planet', 'lite', 'myplanet', 'typed-other' ]);
    expect(router.navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: expect.objectContaining({ answer: [ '2:no', '2:other', '3:river' ] })
    }));

    component.activeFilters[1].clear();
    expect(component.submissions.filteredData.map((s: any) => s._id))
      .toEqual([ 'planet', 'lite', 'myplanet', 'typed-other', 'well-only' ]);
  });

  it('compares by team or by a question from the url, never together with one team\'s filter', () => {
    const query = new BehaviorSubject(convertToParamMap({ compare: 'team', team: 'team-a' }));
    const component = createResultsComponent(query);
    const router = (component as any).router;
    const urlParams = () => router.navigate.mock.lastCall[1].queryParams;
    const survey = { questions: [ { type: 'select', body: 'Age?', choices: [ { id: 'old', text: 'Old' } ] } ] };
    (component as any).couchService.get = () => of(survey);
    component.ngOnInit();
    expect(component.surveyFilter.teamId).toBe('');
    expect(component.comparisons.map(({ value }) => value)).toEqual([ 'q1' ]);

    (component as any).loadTeamNames([ { team: { _id: 'team-b', name: 'B' } }, { team: { _id: 'team-a', name: 'A' } } ]);
    expect(component.comparison).toMatchObject({ value: 'team', groups: [ { label: 'A' }, { label: 'B' } ] });

    component.setSurveyFilter({ teamId: 'team-a' });
    expect(component.comparison).toBeNull();
    expect(urlParams()).toMatchObject({ team: 'team-a', compare: null });

    component.setCompareBy('q1');
    expect(urlParams()).toMatchObject({ team: 'team-a', compare: 'q1' });

    component.setCompareBy('team');
    expect(urlParams()).toMatchObject({ team: null, compare: 'team' });
  });

  it('shows a team only its own survey\'s answers, with no team column, picker or url team filter', () => {
    const params = { surveyId: 'copy-1', teamId: 'team-a' };
    const submissionsUpdated$ = new Subject<any[]>();
    const courses$ = new Subject<any[]>();
    const updateSubmissions = vi.fn();
    const findAll = vi.fn(() => new Subject());
    const component = new SubmissionsComponent(
      {} as any,
      {
        snapshot: { paramMap: { get: (key: string) => params[key] ?? null }, data: {} },
        queryParamMap: new BehaviorSubject(convertToParamMap({ team: 'team-b' }))
      } as any,
      { submissionsUpdated$, updateSubmissions, submissionName: () => 'Collector' } as any,
      {} as any,
      { requestCourses: vi.fn(), coursesListener$: () => courses$ } as any,
      { configuration: {} } as any,
      { start: vi.fn(), stop: vi.fn() } as any,
      { get: () => new Subject(), findAll } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );
    component.ngOnInit();
    submissionsUpdated$.next([
      { _id: 'answer', type: 'survey', status: 'complete', user: { name: 'collector' }, parent: { _id: 'copy-1', name: 'Survey' },
        team: { _id: 'team-a', name: 'Team A' }, lastUpdateTime: 1 }
    ]);
    courses$.next([]);

    expect(updateSubmissions).toHaveBeenCalledWith(
      { query: findDocuments({ 'parent._id': 'copy-1', type: 'survey', status: 'complete' }, surveyResultFields) }
    );
    expect(findAll).not.toHaveBeenCalled();
    expect(component.displayedColumns).not.toContain('team');
    expect(component.teamNames.size).toBe(0);
    expect(component.surveyFilter.teamId).toBe('');
  });
});
