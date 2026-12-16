import { of, NEVER } from 'rxjs';
import { vi } from 'vitest';
import { CoursesViewDetailDialogComponent } from './courses-view-detail.component';

describe('CoursesViewDetailDialogComponent', () => {
  const course = { _id: 'c1', steps: [ { stepTitle: 'S1' } ] };
  const progress = [ { stepNum: 1, passed: true } ];

  const createComponent = (courseIds: string[]) => {
    const coursesService = {
      requestCourse: vi.fn(),
      courseUpdated$: of({ course, progress }),
      courseTagsListener$: () => NEVER,
      canManageCourse: vi.fn(() => false)
    };
    const component = new CoursesViewDetailDialogComponent(
      {} as any, {} as any, { courseId: 'c1' }, coursesService as any,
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
});
