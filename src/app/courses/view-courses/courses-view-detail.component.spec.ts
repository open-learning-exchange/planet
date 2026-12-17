import { NEVER, Subject } from 'rxjs';
import { vi } from 'vitest';
import { CoursesViewDetailDialogComponent } from './courses-view-detail.component';

describe('CoursesViewDetailDialogComponent', () => {
  it('closes with the loading overlay when its course no longer exists', () => {
    const courseNotFound$ = new Subject<string>();
    const dialogRef = { close: vi.fn() };
    const loading = { start: vi.fn(), stop: vi.fn() };
    const component = new CoursesViewDetailDialogComponent(
      {} as any, {} as any, { courseId: 'c1' }, dialogRef as any,
      { courseUpdated$: NEVER, courseNotFound$, courseTagsListener$: () => NEVER, requestCourse: vi.fn() } as any,
      loading as any
    );

    component.ngOnInit();
    courseNotFound$.next('c1');

    expect(loading.stop).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });
});
