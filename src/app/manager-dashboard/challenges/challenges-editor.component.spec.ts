import { TestBed } from '@angular/core/testing';
import { convertToParamMap } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { vi } from 'vitest';

import { ChallengesService } from '@shared/challenges/challenges.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';

import { ChallengesEditorComponent } from './challenges-editor.component';
import { CHALLENGE_RECIPES } from './challenges-recipes.constants';

describe('ChallengesEditorComponent', () => {
  let managerService: any;

  const createComponent = (id?: string) => {
    const stateService = { configuration: { currency: { code: 'GTQ', symbol: 'Q' } } };
    const challengesService = new ChallengesService(
      {} as any, new DialogGuardService({} as any), { userChange$: EMPTY } as any, stateService as any
    );
    const progressService = {
      userProgress: vi.fn().mockReturnValue({ tasks: [], earned: 0, complete: false, succeeded: false }),
      maxEarnable: vi.fn().mockReturnValue(0),
      groupTotals: vi.fn().mockReturnValue(of({ earned: 0, learners: 0 }))
    };
    const coursesService = { requestCourses: vi.fn(), getCourseNameFromId: vi.fn().mockReturnValue(''), local: { courses: [] } };
    const route = { snapshot: { paramMap: convertToParamMap(id ? { id } : {}) } };
    const component = TestBed.runInInjectionContext(() => new ChallengesEditorComponent(
      route as any, { navigate: vi.fn() } as any, {} as any, challengesService, progressService as any, managerService,
      coursesService as any, { start: vi.fn(), stop: vi.fn() } as any, { showMessage: vi.fn(), showAlert: vi.fn() } as any
    ));
    component.scroller = { nativeElement: { scrollTop: 0 } } as any;
    component.ngOnInit();
    return component;
  };

  beforeEach(() => {
    let taskCount = 0;
    managerService = {
      getChallenge: vi.fn(),
      save: vi.fn().mockReturnValue(of({})),
      newTaskId: vi.fn(() => `task${++taskCount}`),
      existingCover: vi.fn().mockReturnValue([ { name: 'cover.webp' } ]),
      targetTitles: vi.fn().mockReturnValue(of({}))
    };
  });

  it('saves a recipe with only the fields each task type uses', () => {
    const component = createComponent();
    component.pickRecipe(CHALLENGE_RECIPES.find(recipe => recipe.title === 'Course and voices'));
    component.tasks.at(0).patchValue({ targetId: 'course-1' });
    component.tasks.at(2).patchValue({ targetId: 'survey-1', courseId: 'course-1' });
    component.form.patchValue({ title: 'Reto', goal: 200, startDate: new Date(2026, 11, 1), endDate: new Date(2026, 11, 31) });

    component.save();

    const [ doc ] = managerService.save.mock.calls[0];
    expect(doc).toMatchObject({ type: 'challenge', enabled: true, title: 'Reto', startsAt: '2026-12-01', endsAt: '2026-12-31' });
    expect(doc.tasks).toEqual([
      { id: 'task1', type: 'course_join', reward: 0, targetId: 'course-1' },
      { id: 'task2', type: 'voice_post', reward: 2, countBy: 'day', maxCount: 5 },
      { id: 'task3', type: 'survey_complete', reward: 1, targetId: 'survey-1', courseId: 'course-1' }
    ]);
  });

  it('describes and saves rewards the way the engine pays them', () => {
    const component = createComponent();
    component.addTask('voice_post');
    component.addTask('resource_open');
    component.tasks.at(1).patchValue({ targetId: 'resource-1', requiredCount: 3 });

    expect(component.rewardRule(component.tasks.at(0).value)).toBe('Q1 each · up to 1');
    expect(component.rewardRule(component.tasks.at(1).value)).toBe('Q1 once');

    component.form.patchValue({ title: 'Reto', goal: 100, startDate: new Date(2026, 11, 1), endDate: new Date(2026, 11, 31) });
    component.save();
    const [ doc ] = managerService.save.mock.calls[0];
    expect(doc.tasks[1]).toEqual({ id: 'task2', type: 'resource_open', reward: 1, targetId: 'resource-1' });
  });

  it('opens a saved challenge on its review, locks its tasks and saves over the stored doc', () => {
    const stored = {
      _id: 'reto', _rev: '3-a', type: 'challenge', title: 'Reto', enabled: false, goal: 100, startsAt: '2026-12-01', endsAt: '2026-12-31',
      coverFileName: 'cover.webp', _attachments: { 'cover.webp': { stub: true } },
      tasks: [ { id: 'visit', type: 'login', reward: 1, countBy: 'day', maxCount: 3 } ]
    };
    managerService.getChallenge.mockReturnValue(of(stored));
    const component = createComponent('reto');

    expect(component.step).toBe(4);
    expect([ 1, 2, 3, 4 ].map(step => component.canGoTo(step))).toEqual([ false, true, true, true ]);
    expect(component.isLocked(component.tasks.at(0))).toBe(true);

    component.tasks.at(0).patchValue({ reward: 2 });
    component.save();

    const [ doc, coverState ] = managerService.save.mock.calls[0];
    expect(doc).toMatchObject({ _rev: '3-a', enabled: false, coverFileName: 'cover.webp', _attachments: stored._attachments });
    expect(doc.tasks).toEqual([ { id: 'visit', type: 'login', reward: 2, countBy: 'day', maxCount: 3 } ]);
    expect(coverState.retained).toEqual([ { name: 'cover.webp' } ]);
  });
});
