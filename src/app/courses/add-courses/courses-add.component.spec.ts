import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule, FormsModule, FormBuilder } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';
import { MatDialog } from '@angular/material/dialog';

import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { CouchService } from '@shared/database/couchdb.service';
import { MaterialModule } from '@shared/material.module';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { FileUploadComponent } from '@shared/forms/file-upload.component';

import { CoursesAddComponent } from './courses-add.component';
import { CoursesStepComponent } from './courses-step.component';
import { CoursesService } from '../courses.service';
import { stepOrderSignature } from '../courses.utils';
import { ValidatorService } from '../../validators/validator.service';

describe('CoursesAddComponent', () => {
  let component: CoursesAddComponent;
  let fixture: ComponentFixture<CoursesAddComponent>;

  const stubUndecodableImage = () => {
    const originalImage = window.Image;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    class ErrorImage {
      onerror: () => void = () => {};

      set src(_value: string) {
        setTimeout(() => this.onerror());
      }
    }
    (window as any).Image = ErrorImage;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:cover');
    URL.revokeObjectURL = vi.fn();
    return () => {
      (window as any).Image = originalImage;
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule, FormsModule, RouterTestingModule.withRoutes([
        { path: 'courses', component: CoursesAddComponent }
      ]), MaterialModule, BrowserAnimationsModule, CoursesAddComponent, FormErrorMessagesComponent],
      providers: [
        CouchService,
        { provide: ValidatorService, useValue: { isUnique$: () => of(null) } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: { get: () => undefined },
              params: {}
            }
          }
        },
        {
          provide: Router,
          useValue: {
            url: '/courses/add',
            createUrlTree: vi.fn().mockReturnValue({}),
            serializeUrl: vi.fn().mockReturnValue('/courses/add;continue=true'),
            navigate: vi.fn()
          }
        }
      ]
    });
    fixture = TestBed.createComponent(CoursesAddComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('rejects undecodable covers and reports a failed save after the cover changes', async () => {
    const restoreImage = stubUndecodableImage();
    const showAlert = vi.spyOn(TestBed.inject(PlanetMessageService), 'showAlert');
    const addedCover = { file: new File([ new Uint8Array(2 * 1024 * 1024 + 1) ], 'bad.png', { type: 'image/png' }) } as any;
    const coverUpload = {
      added: [ addedCover ],
      removeAdded: vi.fn(() => component.onCoverStateChange({ retained: [], removed: [], added: [] }))
    };
    component.coverUploadComponent = coverUpload as any;

    try {
      component.onCoverStateChange({ retained: [], removed: [], added: [ addedCover ] });
      await vi.waitFor(() => expect(coverUpload.removeAdded).toHaveBeenCalledWith(0));

      expect((component as any).coverState.added).toEqual([]);
      expect(showAlert).toHaveBeenCalledWith(expect.stringContaining('could not be processed'));

      component.coverUploadComponent = undefined;
      component.setCoverState({ retained: [], removed: [], added: [ addedCover ] });
      await (component as any).validateAddedCover(addedCover);
      expect((component as any).coverState.added).toEqual([]);

      component.setCoverState({ retained: [], removed: [], added: [ addedCover ] });
      component.updateCourse(component.courseForm.getRawValue());
      component.setCoverState({ retained: [], removed: [], added: [] });
      await vi.waitFor(() => expect(showAlert).toHaveBeenLastCalledWith('There was an error saving this course'));
    } finally {
      restoreImage();
    }
  });

  it('reuses a cover check until the existing attachment names change', async () => {
    const restoreImage = stubUndecodableImage();
    const addedCover = { file: new File([ 'image' ], 'cover.png', { type: 'image/png' }) } as any;
    const saveCourse = vi.spyOn(component as any, 'saveCourseDocument').mockReturnValue(of([ {} ]));
    vi.spyOn(component, 'courseChangeComplete').mockImplementation(() => undefined);
    component.savedCourse = { _attachments: { 'cover.png': {} } };

    try {
      component.onCoverStateChange({ retained: [], removed: [], added: [ addedCover ] });
      await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledOnce());
      component.updateCourse(component.courseForm.getRawValue());
      await vi.waitFor(() => expect(saveCourse).toHaveBeenCalledOnce());

      expect((saveCourse.mock.calls[0][0] as any).coverFileName).toBe('cover-1.png');
      expect(Object.keys((saveCourse.mock.calls[0][0] as any)._attachments)).toEqual([ 'cover.png', 'cover-1.png' ]);
      expect(URL.createObjectURL).toHaveBeenCalledOnce();

      component.savedCourse._attachments['cover-1.png'] = {};
      component.updateCourse(component.courseForm.getRawValue());
      await vi.waitFor(() => expect(saveCourse).toHaveBeenCalledTimes(2));

      expect((saveCourse.mock.calls[1][0] as any).coverFileName).toBe('cover-2.png');
      expect(URL.createObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      restoreImage();
    }
  });

  const returnFromBuilder = (saved: any, stash: any) => {
    vi.useFakeTimers();
    TestBed.inject(CoursesService).course = stash;
    (TestBed.inject(ActivatedRoute).snapshot.params as any).continue = 'true';
    const saved$ = new Subject<any>();
    vi.spyOn(TestBed.inject(CoursesService), 'getDraft').mockReturnValue(undefined);
    vi.spyOn(TestBed.inject(CouchService), 'get').mockReturnValue(saved$);
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    vi.spyOn(component as any, 'normalizedCover').mockResolvedValue({});
    const saveDraft = vi.spyOn(TestBed.inject(CoursesService), 'saveDraft').mockImplementation(() => undefined);
    const updateCourse = vi.spyOn(component, 'updateCourse');
    const upload = new FileUploadComponent();
    upload.stateChange.subscribe(state => component.onCoverStateChange(state));
    component.coverUploadComponent = upload;

    component.ngOnInit();
    upload.ngOnChanges({ existingAttachments: {} as any });
    saved$.next(saved);
    saved$.complete();
    upload.existingAttachments = component.existingCoverAttachments;
    upload.ngOnChanges({ existingAttachments: {} as any });
    vi.advanceTimersByTime(1500);
    return { saveDraft, updateCourse };
  };

  it('returns from the test or survey builder into the draft without saving the course', () => {
    const cover = { file: new File([ 'image' ], 'cover.png', { type: 'image/png' }) };
    const { saveDraft, updateCourse } = returnFromBuilder({ _id: 'course-1', _rev: '1-a', courseTitle: 'Course', steps: [] }, {
      courseId: 'course-1',
      form: { courseTitle: 'Course', description: 'Description' },
      steps: [ { stepTitle: 'Step', description: '', resources: [], survey: { _id: 'survey-1' } } ],
      coverState: { retained: [], removed: [], added: [ cover ] }
    });

    expect(updateCourse).not.toHaveBeenCalled();
    expect(saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({
      steps: [ expect.objectContaining({ survey: { _id: 'survey-1' } }) ]
    }), undefined);
    expect((component as any).coverState).toEqual({ retained: [], removed: [], added: [ expect.objectContaining({ file: cover.file }) ] });
  });

  it('writes no draft when nothing changed during the builder round trip', () => {
    const step = { stepTitle: 'Step', description: '', resources: [], exam: { _id: 'exam-1' } };
    const existingCover = { name: 'cover.webp', contentType: 'image/webp', url: 'cover-url' };
    component.courseId = 'course-1';
    const { saveDraft, updateCourse } = returnFromBuilder(
      { _id: 'course-1', _rev: '1-a', courseTitle: 'Course', description: 'Description', steps: [ step ] },
      {
        courseId: 'course-1',
        form: { courseTitle: 'Course', description: 'Description' },
        steps: [ step ],
        coverState: { retained: [ existingCover ], removed: [], added: [] }
      }
    );

    expect(updateCourse).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
    expect((component as any).coverState).toEqual({ retained: [ existingCover ], removed: [], added: [] });
  });

  it('writes no draft when a step saved before passingRequired existed is opened', () => {
    vi.useFakeTimers();
    vi.spyOn(TestBed.inject(CoursesService), 'getDraft').mockReturnValue(undefined);
    vi.spyOn(TestBed.inject(CouchService), 'get').mockReturnValue(of({
      _id: 'course-1', _rev: '1-a', courseTitle: 'Course', description: 'Description',
      steps: [ { stepTitle: 'Step', description: 'Text', resources: [] } ]
    }));
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    const saveDraft = vi.spyOn(TestBed.inject(CoursesService), 'saveDraft').mockImplementation(() => undefined);
    component.courseId = 'course-1';
    component.ngOnInit();
    const stepEditor = new CoursesStepComponent({} as any, new FormBuilder().nonNullable, {} as any, {} as any, {} as any);
    stepEditor.steps = component.steps;
    stepEditor.stepsChange.subscribe(steps => component.steps = steps);

    stepEditor.stepClick(0);
    vi.advanceTimersByTime(1000);

    expect(saveDraft).not.toHaveBeenCalled();
  });

  it('opens a new course without requesting a saved course', () => {
    vi.spyOn(TestBed.inject(CoursesService), 'getDraft').mockReturnValue(undefined);
    const get = vi.spyOn(TestBed.inject(CouchService), 'get');
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    component.ngOnInit();

    expect(get).not.toHaveBeenCalled();
    expect(component.pageType).toBe('Add');
  });

  it('clears an invalid cover when Save finishes before selection validation', async () => {
    const restoreImage = stubUndecodableImage();
    const addedCover = { file: new File([ new Uint8Array(2 * 1024 * 1024 + 1) ], 'bad.png', { type: 'image/png' }) } as any;
    const showAlert = vi.spyOn(TestBed.inject(PlanetMessageService), 'showAlert');

    try {
      component.setCoverState({ retained: [], removed: [], added: [ addedCover ] });
      component.updateCourse(component.courseForm.getRawValue());
      await vi.waitFor(() => expect(showAlert).toHaveBeenCalledWith(expect.stringContaining('could not be processed')));

      expect((component as any).coverState.added).toEqual([]);
    } finally {
      restoreImage();
    }
  });

  it('should mark the course title as required when an empty form is submitted', () => {
    component.onSubmit();
    expect(component.courseForm.controls.courseTitle.hasError('required')).toBe(true);
  });

  it('should navigate back when cancel is clicked', () => {
    const router = TestBed.inject(Router);
    component.cancel();
    expect(router.navigate).toHaveBeenCalledWith(
      [ '../' ],
      { relativeTo: TestBed.inject(ActivatedRoute) }
    );
  });

  it('should not open dialog when deleteDraft is called and draftExists is false', () => {
    const dialog = TestBed.inject(MatDialog);
    const openSpy = vi.spyOn(dialog, 'open');
    component.draftExists = false;
    component.deleteDraft();
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('should navigateBack to courses list or course view, ignoring matrix params', () => {
    const router: any = TestBed.inject(Router);
    const route = TestBed.inject(ActivatedRoute);
    const urlExpectations: [ string, string ][] = [
      [ '/courses/add', '../' ],
      [ '/courses/add;continue=true', '../' ],
      [ '/courses/update/123', '../../' ],
      [ '/courses/update/123;continue=true', '../../' ],
      [ '/courses/view/123/update', '../' ],
      [ '/courses/view/123/update;continue=true', '../' ],
      [ '/myDashboard/myCourses/add;continue=true', '../' ]
    ];
    for (const [ url, expected ] of urlExpectations) {
      router.url = url;
      component.navigateBack();
      const calls = router.navigate.mock.calls;
      expect(calls[calls.length - 1]).toEqual([ [ expected ], { relativeTo: route } ]);
    }
  });

  it('should open confirmation dialog when deleteDraft is called and draftExists is true', () => {
    const dialog = TestBed.inject(MatDialog);
    const afterClosed$ = new Subject<void>();
    const dialogRef = { close: vi.fn(), afterClosed: () => afterClosed$ } as any;
    const openSpy = vi.spyOn(dialog, 'open').mockReturnValue(dialogRef);
    const deleteDraftSpy = vi.spyOn(TestBed.inject(CoursesService), 'deleteDraft').mockImplementation(() => undefined);
    component.courseForm.controls.courseTitle.setValue('Test draft');
    component.draftExists = true;
    component.deleteDraft();
    expect(openSpy).toHaveBeenCalledWith(DialogsPromptComponent, expect.objectContaining({
      data: expect.objectContaining({
        changeType: 'delete',
        type: 'courseDraft',
        displayName: 'Test draft'
      })
    }));
    const config = openSpy.mock.calls[0][1] as any;
    if (config === undefined) {
      throw new Error('Expected the course draft dialog configuration');
    }
    expect(config.data.okClick).toEqual(expect.objectContaining({
      request: expect.anything(),
      onNext: expect.any(Function)
    }));
    expect(component.deleteDialog).toBe(dialogRef);
    afterClosed$.next();
    expect(component.deleteDialog).toBeNull();
    expect(component.draftExists).toBe(true);
    expect(deleteDraftSpy).not.toHaveBeenCalled();
  });

  it('should discard the draft when the confirmation is accepted', () => {
    const dialog = TestBed.inject(MatDialog);
    const dialogRef = { close: vi.fn(), afterClosed: () => new Subject<void>() } as any;
    const openSpy = vi.spyOn(dialog, 'open').mockReturnValue(dialogRef);
    const deleteDraftSpy = vi.spyOn(TestBed.inject(CoursesService), 'deleteDraft').mockImplementation(() => undefined);
    const showMessageSpy = vi.spyOn(TestBed.inject(PlanetMessageService), 'showMessage');
    const coverUpload = { clear: vi.fn() };
    component.coverUploadComponent = coverUpload as any;
    component.coursesStepComponent = { toList: vi.fn() } as any;
    component.courseId = 'new-draft';
    component.existingCoverAttachments = [ {
      name: 'draft-cover.png',
      contentType: 'image/png',
      url: 'draft-cover-url'
    } ];
    component.courseForm.patchValue({
      courseTitle: 'New draft',
      description: 'Draft description'
    });
    component.draftExists = true;

    component.deleteDraft();
    const config = openSpy.mock.calls[0][1] as any;
    if (config === undefined) {
      throw new Error('Expected the course draft dialog configuration');
    }
    config.data.okClick.request.subscribe(config.data.okClick.onNext);

    expect(component.draftExists).toBe(false);
    expect(component.courseForm.controls.courseTitle.value).toBe('');
    expect(component.courseForm.controls.description.value).toBe('');
    expect(component.existingCoverAttachments).toEqual([]);
    expect(coverUpload.clear).toHaveBeenCalled();
    expect(deleteDraftSpy).toHaveBeenCalledWith(component.courseId);
    expect(showMessageSpy).toHaveBeenCalledWith('Draft discarded');
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('should restore the saved course when an edited draft is discarded', () => {
    const dialog = TestBed.inject(MatDialog);
    const dialogRef = { close: vi.fn(), afterClosed: () => new Subject<void>() } as any;
    const openSpy = vi.spyOn(dialog, 'open').mockReturnValue(dialogRef);
    vi.spyOn(TestBed.inject(CoursesService), 'deleteDraft').mockImplementation(() => undefined);
    component.coursesStepComponent = { toList: vi.fn() } as any;
    component.savedCourse = {
      _id: 'saved-course',
      courseTitle: 'Saved course',
      description: 'Saved description',
      coverFileName: 'saved-cover.png',
      _attachments: {
        'saved-cover.png': { content_type: 'image/png' }
      },
      steps: [ {
        stepTitle: 'Saved step',
        description: 'Saved step description',
        resources: [],
        images: []
      } ],
      tags: [ 'saved-tag' ]
    };
    component.courseForm.patchValue({
      courseTitle: 'Edited draft',
      description: 'Edited description'
    });
    component.courseForm.markAsDirty();
    component.draftExists = true;

    component.deleteDraft();
    const config = openSpy.mock.calls[0][1] as any;
    if (config === undefined) {
      throw new Error('Expected the course draft dialog configuration');
    }
    config.data.okClick.request.subscribe(config.data.okClick.onNext);

    expect(component.courseForm.controls.courseTitle.value).toBe('Saved course');
    expect(component.courseForm.controls.description.value).toBe('Saved description');
    expect(component.steps[0].stepTitle).toBe('Saved step');
    expect(component.tags.value).toEqual([ 'saved-tag' ]);
    expect(component.existingCoverAttachments).toHaveLength(1);
    expect(component.existingCoverAttachments[0].name).toBe('saved-cover.png');
    expect(component.courseForm.pristine).toBe(true);
  });

  it('remaps course progress and strips originStepNum when saving reordered steps', async () => {
    const saved = {
      _id: 'course-1',
      _rev: '1-a',
      courseTitle: 'Course',
      description: 'Description',
      steps: [
        { stepTitle: 'Step A', description: '', resources: [], images: [] },
        { stepTitle: 'Step B', description: '', resources: [], images: [] },
        { stepTitle: 'Step C', description: '', resources: [], images: [] }
      ]
    };
    const couchService = TestBed.inject(CouchService);
    const coursesService = TestBed.inject(CoursesService);
    vi.spyOn(coursesService, 'getDraft').mockReturnValue(undefined);
    vi.spyOn(couchService, 'get').mockReturnValue(of(saved));
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    const updateDoc = vi.spyOn(couchService, 'updateDocument').mockReturnValue(of({ id: 'course-1', rev: '2-b' }));
    vi.spyOn(couchService, 'bulkDocs').mockReturnValue(of([]));
    const remapProgress = vi.spyOn(coursesService, 'remapCourseProgress').mockReturnValue(of([]));
    vi.spyOn(component, 'courseChangeComplete').mockImplementation(() => undefined);

    component.courseId = 'course-1';
    component.ngOnInit();
    component.steps = [ component.steps[2], component.steps[0], component.steps[1] ];
    component.updateCourse(component.courseForm.getRawValue());

    await vi.waitFor(() => expect(remapProgress).toHaveBeenCalledOnce());
    const savedDoc = updateDoc.mock.calls[0][1] as any;
    expect(savedDoc.steps.map((s: any) => s.stepTitle)).toEqual([ 'Step C', 'Step A', 'Step B' ]);
    expect(savedDoc.steps.every((s: any) => !('originStepNum' in s))).toBe(true);
    expect(remapProgress).toHaveBeenCalledWith('course-1', new Map([ [ 3, 1 ], [ 1, 2 ], [ 2, 3 ] ]), 3);
  });

  it('skips remapping course progress when saving a draft tagged from an older step order', async () => {
    const originalSteps = [
      { stepTitle: 'Step A', description: '', resources: [], images: [] },
      { stepTitle: 'Step B', description: '', resources: [], images: [] }
    ];
    const saved = {
      _id: 'course-1',
      _rev: '2-b',
      courseTitle: 'Course',
      description: 'Description',
      steps: [
        { stepTitle: 'Step B', description: '', resources: [], images: [] },
        { stepTitle: 'Step A', description: '', resources: [], images: [] }
      ]
    };
    const staleDraft = {
      courseTitle: 'Course',
      description: 'Description',
      stepOriginSignature: stepOrderSignature(originalSteps),
      steps: [
        { stepTitle: 'Step B', description: '', resources: [], images: [], originStepNum: 2 },
        { stepTitle: 'Step A', description: '', resources: [], images: [], originStepNum: 1 }
      ],
      tags: []
    };
    const couchService = TestBed.inject(CouchService);
    const coursesService = TestBed.inject(CoursesService);
    vi.spyOn(coursesService, 'getDraft').mockReturnValue(staleDraft);
    vi.spyOn(couchService, 'get').mockReturnValue(of(saved));
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    const updateDoc = vi.spyOn(couchService, 'updateDocument').mockReturnValue(of({ id: 'course-1', rev: '3-c' }));
    vi.spyOn(couchService, 'bulkDocs').mockReturnValue(of([]));
    const remapProgress = vi.spyOn(coursesService, 'remapCourseProgress').mockReturnValue(of([]));
    const complete = vi.spyOn(component, 'courseChangeComplete').mockImplementation(() => undefined);

    component.courseId = 'course-1';
    component.ngOnInit();
    component.updateCourse(component.courseForm.getRawValue());

    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    const savedDoc = updateDoc.mock.calls[0][1] as any;
    expect(savedDoc.steps.every((s: any) => !('originStepNum' in s))).toBe(true);
    expect(remapProgress).not.toHaveBeenCalled();
  });

  it('still remaps course progress when the course _rev changed from editing a test while reordering', async () => {
    const initialSteps = [
      { stepTitle: 'Step A', description: '', resources: [], images: [], exam: { _id: 'exam-1', _rev: '1-e' } },
      { stepTitle: 'Step B', description: '', resources: [], images: [], exam: { _id: 'exam-2', _rev: '1-e' } }
    ];
    const savedAfterTestEdit = {
      _id: 'course-1',
      _rev: '2-b',
      courseTitle: 'Course',
      description: 'Description',
      steps: [
        { stepTitle: 'Step A', description: '', resources: [], images: [], exam: { _id: 'exam-1', _rev: '2-e' } },
        { stepTitle: 'Step B', description: '', resources: [], images: [], exam: { _id: 'exam-2', _rev: '1-e' } }
      ]
    };
    const reorderedDraft = {
      courseTitle: 'Course',
      description: 'Description',
      stepOriginSignature: stepOrderSignature(initialSteps),
      steps: [
        { stepTitle: 'Step B', description: '', resources: [], images: [], exam: { _id: 'exam-2', _rev: '1-e' }, originStepNum: 2 },
        { stepTitle: 'Step A', description: '', resources: [], images: [], exam: { _id: 'exam-1', _rev: '2-e' }, originStepNum: 1 }
      ],
      tags: []
    };
    const couchService = TestBed.inject(CouchService);
    const coursesService = TestBed.inject(CoursesService);
    vi.spyOn(coursesService, 'getDraft').mockReturnValue(reorderedDraft);
    vi.spyOn(couchService, 'get').mockReturnValue(of(savedAfterTestEdit));
    vi.spyOn(TestBed.inject(StateService), 'getCouchState').mockReturnValue(of([]));
    vi.spyOn(couchService, 'updateDocument').mockReturnValue(of({ id: 'course-1', rev: '3-c' }));
    vi.spyOn(couchService, 'bulkDocs').mockReturnValue(of([]));
    const remapProgress = vi.spyOn(coursesService, 'remapCourseProgress').mockReturnValue(of([]));
    vi.spyOn(component, 'courseChangeComplete').mockImplementation(() => undefined);

    component.courseId = 'course-1';
    component.ngOnInit();
    component.updateCourse(component.courseForm.getRawValue());

    await vi.waitFor(() => expect(remapProgress).toHaveBeenCalledOnce());
    expect(remapProgress).toHaveBeenCalledWith('course-1', new Map([ [ 2, 1 ], [ 1, 2 ] ]), 2);
  });

  it('skips remapping when returning from the builder without a draft after another editor changed step order', async () => {
    const originalSteps = [
      { stepTitle: 'Step A', description: '', resources: [], images: [] },
      { stepTitle: 'Step B', description: '', resources: [], images: [] }
    ];
    const savedWithInsertedStep = {
      _id: 'course-1',
      _rev: '2-b',
      courseTitle: 'Course',
      description: 'Description',
      steps: [
        { stepTitle: 'Inserted', description: '', resources: [], images: [] },
        ...originalSteps
      ]
    };
    const couchService = TestBed.inject(CouchService);
    const coursesService = TestBed.inject(CoursesService);
    component.courseId = 'course-1';
    returnFromBuilder(savedWithInsertedStep, {
      courseId: 'course-1',
      form: { courseTitle: 'Course', description: 'Description' },
      stepOriginSignature: stepOrderSignature(originalSteps),
      steps: [
        { stepTitle: 'Step B', description: '', resources: [], images: [], originStepNum: 2 },
        { stepTitle: 'Step A', description: '', resources: [], images: [], originStepNum: 1 }
      ],
      coverState: { retained: [], removed: [], added: [] }
    });
    vi.useRealTimers();
    vi.spyOn(couchService, 'updateDocument').mockReturnValue(of({ id: 'course-1', rev: '3-c' }));
    vi.spyOn(couchService, 'bulkDocs').mockReturnValue(of([]));
    const remapProgress = vi.spyOn(coursesService, 'remapCourseProgress').mockReturnValue(of([]));
    const complete = vi.spyOn(component, 'courseChangeComplete').mockImplementation(() => undefined);

    component.updateCourse(component.courseForm.getRawValue());

    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(remapProgress).not.toHaveBeenCalled();
  });
});
