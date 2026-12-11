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
    { submissionsUpdated$: new Subject(), updateSubmissions: vi.fn() } as any,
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
      queryParams: { from: '2026-11-10', to: null, team: null },
      replaceUrl: true
    }));

    component.submissionAction({ _id: 'response-1', type: 'survey', status: 'complete' });
    expect(router.navigate).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ queryParamsHandling: 'preserve' }));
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
