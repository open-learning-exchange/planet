import { of, NEVER, Subject } from 'rxjs';
import { vi } from 'vitest';
import { CoursesViewDetailDialogComponent } from './courses-view-detail.component';

describe('CoursesViewDetailDialogComponent', () => {
  const course = { _id: 'c1', steps: [ { stepTitle: 'S1' } ] };
  const progress = [ { stepNum: 1, passed: true } ];

  const createComponent = (courseIds: string[]) => {
    const coursesService = {
      requestCourse: vi.fn(),
      courseUpdated$: of({ course, progress }),
      courseNotFound$: NEVER,
      courseTagsListener$: () => NEVER,
      canManageCourse: vi.fn(() => false)
    };
    const component = new CoursesViewDetailDialogComponent(
      {} as any, {} as any, { courseId: 'c1' }, { close: vi.fn() } as any, coursesService as any,
      { start: vi.fn(), stop: vi.fn() } as any, { shelf: { courseIds } } as any
    );
    component.ngOnInit();
    return component;
  };

  it('keeps the learner progress when the course is in myCourses', () => {
    const component = createComponent([ 'c1' ]);

    expect(component.isUserEnrolled).toBe(true);
    expect(component.progress).toEqual(progress);
  });

  it('does not mark the learner enrolled when the course is not in myCourses', () => {
    expect(createComponent([ 'other' ]).isUserEnrolled).toBe(false);
  });

  it('closes with the loading overlay when its course no longer exists', () => {
    const courseNotFound$ = new Subject<string>();
    const dialogRef = { close: vi.fn() };
    const loading = { start: vi.fn(), stop: vi.fn() };
    const component = new CoursesViewDetailDialogComponent(
      {} as any, {} as any, { courseId: 'c1' }, dialogRef as any,
      { courseUpdated$: NEVER, courseNotFound$, courseTagsListener$: () => NEVER, requestCourse: vi.fn() } as any,
      loading as any, {} as any
    );

    component.ngOnInit();
    courseNotFound$.next('c1');

    expect(loading.stop).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });
});
