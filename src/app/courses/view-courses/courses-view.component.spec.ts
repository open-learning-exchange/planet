import { signal } from '@angular/core';
import { NEVER, of, Subject } from 'rxjs';
import { vi } from 'vitest';
import { CoursesViewComponent } from './courses-view.component';

describe('CoursesViewComponent', () => {
  let routerMock: any;
  let component: CoursesViewComponent;

  beforeEach(() => {
    routerMock = { navigate: vi.fn() };
    component = new CoursesViewComponent(
      routerMock as any, { get: () => ({ name: 'u', shelf: { courseIds: [] } }) } as any,
      { snapshot: { data: {} } } as any, {} as any, {} as any,
      { configuration: {} } as any, { isMobile: signal(false) } as any, {} as any, {} as any, {} as any
    );
  });

  it('locks steps and navigates to unlocked step when preceding step passing is required', () => {
    component.courseDetail = {
      steps: [
        { stepTitle: 'S1', exam: { questions: [ {} ] }, passingRequired: true },
        { stepTitle: 'S2' }
      ]
    };
    component.progress = [ { stepNum: 1, passed: false }, { stepNum: 2, passed: true } ];

    expect(component.isStepLocked(0)).toBe(false);
    expect(component.isStepLocked(1)).toBe(true);

    component.viewStep();
    expect(routerMock.navigate).toHaveBeenCalledWith([ './step/1' ], expect.any(Object));
  });

  it('exempts course managers from step locks', () => {
    component.canManage = true;
    component.courseDetail = {
      steps: [
        { stepTitle: 'S1', exam: { questions: [ {} ] }, passingRequired: true },
        { stepTitle: 'S2' }
      ]
    };
    component.progress = [ { stepNum: 1, passed: false } ];

    expect(component.isStepLocked(1)).toBe(false);
  });

  it('prioritizes passed progress record when multiple exist', () => {
    component.courseDetail = {
      steps: [
        { stepTitle: 'S1', exam: { questions: [ {} ] }, passingRequired: true },
        { stepTitle: 'S2' }
      ]
    };
    component.progress = [ { stepNum: 1, passed: false }, { stepNum: 1, passed: true } ];

    expect(component.isStepLocked(1)).toBe(false);
  });

  it.each([ true, false ])('allows the next test after a stored pass with zero attempts (passingRequired: %s)', (passingRequired) => {
    component.courseDetail = {
      steps: [
        { exam: { questions: [ {} ] }, passingRequired, submission: { answers: [] }, attempts: 0 },
        { stepTitle: 'S2' }
      ]
    };
    component.progress = [ { stepNum: 1, passed: false }, { stepNum: 1, passed: true } ];

    component.setStepButtonStatus(component.courseDetail.steps[1], 1);

    expect(component.isStepLocked(1)).toBe(false);
    expect(component.courseDetail.steps[1].isPreviousTestTaken).toBe(true);
  });

  it.each([ [ 'content step', {} ], [ 'step with an empty test', { exam: { questions: [] } } ] ])(
    'does not count a visited %s as a taken test', (_, middleStep) => {
      component.courseDetail = {
        steps: [
          { exam: { questions: [ {} ] }, submission: { answers: [] }, attempts: 0 },
          { stepTitle: 'S2', ...middleStep },
          { stepTitle: 'S3', exam: { questions: [ {} ] }, submission: { answers: [] }, attempts: 0 }
        ]
      };
      component.progress = [ { stepNum: 2, passed: true } ];

      component.setStepButtonStatus(component.courseDetail.steps[2], 2);

      expect(component.courseDetail.steps[2].isPreviousTestTaken).toBeFalsy();
    }
  );

  it('enables the test after an empty first test without visiting it', () => {
    component.courseDetail = {
      steps: [
        { exam: { questions: [] } },
        { stepTitle: 'S2', exam: { questions: [ {} ] }, submission: { answers: [] }, attempts: 0 }
      ]
    };
    component.progress = [];

    component.setStepButtonStatus(component.courseDetail.steps[1], 1);

    expect(component.courseDetail.steps[1].isPreviousTestTaken).toBe(true);
  });

  it('lists the library\'s copy of each step resource it can open and counts the rest', () => {
    const courseUpdated$ = new Subject<any>();
    const inLibrary = { _id: 'in-library', title: 'Renamed in the library', _attachments: { 'lesson.pdf': {} } };
    const coursesService = {
      courseUpdated$,
      libraryStepResources: () => of(new Map<string, any>([ [ 'in-library', inLibrary ], [ 'no-file', { _id: 'no-file' } ] ])),
      courseActivity: vi.fn(),
      canManageCourse: () => false,
      courseTagsListener$: () => NEVER,
      courseNotFound$: NEVER,
      requestCourse: vi.fn(),
      stepResourceSort: () => 0
    };
    component = new CoursesViewComponent(
      routerMock, { get: () => ({ name: 'u' }), shelf: { courseIds: [] } } as any,
      { snapshot: { data: {} }, paramMap: of(new Map([ [ 'id', 'c1' ] ])) } as any, coursesService as any, {} as any,
      { configuration: {}, getCouchState: () => of([]) } as any, { isMobile: signal(false) } as any, {} as any, {} as any,
      { resetRatingInteraction: vi.fn() } as any
    );

    component.ngOnInit();
    const resources = [ { _id: 'in-library' }, { _id: 'deleted', _attachments: {} }, { _id: 'no-file' } ];
    const course = { _id: 'c1', steps: [ { resources } ] };
    courseUpdated$.next({ course });

    expect(component.courseDetail.steps[0].resources).toEqual([ inLibrary ]);
    expect(component.courseDetail.steps[0].unavailableResources).toBe(2);
    // The step page reads the same cached course, so it has to keep every resource
    expect(course.steps[0].resources).toBe(resources);
    component.ngOnDestroy();
  });

  it('shows a step resource once its upload lands, keeping the loaded test and tags and counting one visit', () => {
    const courseUpdated$ = new Subject<any>();
    const library$ = new Subject<Map<string, any>>();
    const tags$ = new Subject<any>();
    const landed = { _id: 'uploading', _attachments: { 'video.mp4': {} } };
    const coursesService = {
      courseUpdated$,
      libraryStepResources: () => library$,
      courseActivity: vi.fn(),
      canManageCourse: () => false,
      courseTagsListener$: () => tags$,
      courseNotFound$: NEVER,
      requestCourse: vi.fn(),
      stepResourceSort: () => 0
    };
    component = new CoursesViewComponent(
      routerMock, { get: () => ({ name: 'u' }), shelf: { courseIds: [] } } as any,
      { snapshot: { data: {} }, paramMap: of(new Map([ [ 'id', 'c1' ] ])) } as any, coursesService as any, {} as any,
      { configuration: {}, getCouchState: () => of([]) } as any, { isMobile: signal(false) } as any, {} as any, {} as any,
      { resetRatingInteraction: vi.fn() } as any
    );

    component.ngOnInit();
    courseUpdated$.next({ course: { _id: 'c1', tags: [], steps: [ { resources: [ { _id: 'uploading' } ] } ] } });
    library$.next(new Map());
    expect(component.courseDetail.steps[0].unavailableResources).toBe(1);
    const loaded = { submission: { answers: [] }, attempts: 1, examText: 'retake', isPreviousTestTaken: true };
    Object.assign(component.courseDetail.steps[0], loaded);
    tags$.next({ courseId: 'c1', tags: [ 'math' ] });
    library$.next(new Map([ [ 'uploading', landed ] ]));

    expect(component.courseDetail.steps[0]).toMatchObject({ ...loaded, resources: [ landed ], unavailableResources: 0 });
    expect(component.courseDetail.tags).toEqual([ 'math' ]);
    expect(coursesService.courseActivity).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });

  it('keeps its tags when they load while the step resources are checked', () => {
    const courseUpdated$ = new Subject<any>();
    const library$ = new Subject<Map<string, any>>();
    const tags$ = new Subject<any>();
    const coursesService = {
      courseUpdated$,
      libraryStepResources: () => library$,
      courseActivity: vi.fn(),
      canManageCourse: () => false,
      courseTagsListener$: () => tags$,
      courseNotFound$: NEVER,
      requestCourse: vi.fn(),
      stepResourceSort: () => 0
    };
    component = new CoursesViewComponent(
      routerMock, { get: () => ({ name: 'u' }), shelf: { courseIds: [] } } as any,
      { snapshot: { data: {} }, paramMap: of(new Map([ [ 'id', 'c1' ] ])) } as any, coursesService as any, {} as any,
      { configuration: {}, getCouchState: () => of([]) } as any, { isMobile: signal(false) } as any, {} as any, {} as any,
      { resetRatingInteraction: vi.fn() } as any
    );

    component.ngOnInit();
    courseUpdated$.next({ course: { _id: 'c1', tags: [], steps: [] } });
    tags$.next({ courseId: 'c1', tags: [ 'math' ] });
    tags$.next({ courseId: 'other-course', tags: [ 'art' ] });
    library$.next(new Map());
    expect(component.courseDetail.tags).toEqual([ 'math' ]);

    courseUpdated$.next({ course: { _id: 'c1', tags: [ 'science' ], steps: [] } });
    library$.next(new Map());
    expect(component.courseDetail.tags).toEqual([ 'science' ]);
    component.ngOnDestroy();
  });

  it('leaves for the courses list when its course no longer exists', () => {
    const courseNotFound$ = new Subject<string>();
    const coursesService = {
      courseUpdated$: NEVER, courseNotFound$, courseTagsListener$: () => NEVER, requestCourse: vi.fn()
    };
    component = new CoursesViewComponent(
      routerMock, { get: () => ({ name: 'u' }), shelf: { courseIds: [] } } as any,
      { snapshot: { data: {} }, paramMap: of(new Map([ [ 'id', 'c1' ] ])) } as any, coursesService as any, {} as any,
      { configuration: {} } as any, { isMobile: signal(false) } as any, {} as any, {} as any,
      { resetRatingInteraction: vi.fn() } as any
    );

    component.ngOnInit();
    courseNotFound$.next('other-course');
    expect(routerMock.navigate).not.toHaveBeenCalled();

    courseNotFound$.next('c1');
    expect(routerMock.navigate).toHaveBeenCalledWith([ '../../' ], expect.objectContaining({ replaceUrl: true }));
    component.ngOnDestroy();
  });
});
