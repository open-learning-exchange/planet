import { vi } from 'vitest';
import { Subject } from 'rxjs';

import { findDocuments } from '@shared/database/mango-queries';

import { SubmissionsComponent } from './submissions.component';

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
    {} as any
  );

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

  it('brings every survey response back when the results page clears its filters', () => {
    const params = { surveyId: 'survey-1' };
    const component = new SubmissionsComponent(
      {} as any,
      { snapshot: { paramMap: { get: (key: string) => params[key] ?? null }, data: {} } } as any,
      { submissionsUpdated$: new Subject(), updateSubmissions: vi.fn() } as any,
      {} as any,
      { requestCourses: vi.fn(), coursesListener$: () => new Subject() } as any,
      { configuration: {} } as any,
      { start: vi.fn() } as any,
      { get: () => new Subject(), findAll: () => new Subject() } as any,
      {} as any
    );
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

  it('shows a team only its own survey\'s answers, with no team column or picker', () => {
    const params = { surveyId: 'copy-1', teamId: 'team-a' };
    const submissionsUpdated$ = new Subject<any[]>();
    const courses$ = new Subject<any[]>();
    const updateSubmissions = vi.fn();
    const findAll = vi.fn(() => new Subject());
    const component = new SubmissionsComponent(
      {} as any,
      { snapshot: { paramMap: { get: (key: string) => params[key] ?? null }, data: {} } } as any,
      { submissionsUpdated$, updateSubmissions, submissionName: () => 'Collector' } as any,
      {} as any,
      { requestCourses: vi.fn(), coursesListener$: () => courses$ } as any,
      { configuration: {} } as any,
      { start: vi.fn(), stop: vi.fn() } as any,
      { get: () => new Subject(), findAll } as any,
      {} as any
    );
    component.ngOnInit();
    submissionsUpdated$.next([
      { _id: 'answer', type: 'survey', status: 'complete', user: { name: 'collector' }, parent: { _id: 'copy-1', name: 'Survey' },
        team: { _id: 'team-a', name: 'Team A' }, lastUpdateTime: 1 }
    ]);
    courses$.next([]);

    expect(updateSubmissions).toHaveBeenCalledWith(
      { query: findDocuments({ 'parent._id': 'copy-1', type: 'survey', status: 'complete' }) }
    );
    expect(findAll).not.toHaveBeenCalled();
    expect(component.displayedColumns).not.toContain('team');
    expect(component.teamNames.size).toBe(0);
  });
});
