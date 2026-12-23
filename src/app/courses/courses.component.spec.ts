import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import { SyncService } from '@shared/database/sync.service';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { TagsService } from '@shared/forms/tags/tags.service';
import { SearchService } from '@shared/search/search.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { CertificationsService } from '@shared/certifications/certifications.service';

import { environment } from '../../environments/environment';
import { CoursesComponent } from './courses.component';
import { CoursesService } from './courses.service';
import { SubmissionsService } from '../submissions/submissions.service';

describe('CoursesComponent', () => {
  let component: CoursesComponent;
  let fixture: ComponentFixture<CoursesComponent>;

  const completionService = new CertificationsService({} as any);
  const certificationsServiceMock = {
    getCertifications: vi.fn().mockReturnValue(of([])),
    isCourseCompleted: vi.fn((course, user) => completionService.isCourseCompleted(course, user)),
    certificationsRequiring: vi.fn()
  };

  const coursesServiceMock = {
    requestCourses: vi.fn(),
    coursesListener$: vi.fn().mockReturnValue(of([])),
    courseAdmissionMany: vi.fn().mockReturnValue(of({})),
    courseResignAdmission: vi.fn().mockReturnValue(of({})),
    getCourseNameFromId: vi.fn((id) => `Course ${id}`),
    canManageCourse: vi.fn().mockReturnValue(false)
  };
  const dialogRefMock = { close: vi.fn() };
  const dialogMock = { open: vi.fn().mockReturnValue(dialogRefMock) };

  const dialogsListServiceMock = {
    getListAndColumns: vi.fn().mockReturnValue(of({ tableData: [], columns: [] }))
  };

  const dialogsFormServiceMock = {
    confirm: vi.fn().mockReturnValue(of({})),
    openDialogsForm: vi.fn()
  };

  const stateServiceMock = {
    configuration: { planetType: 'nation', code: 'planet_code', parentCode: 'earth', parentDomain: 'parent.domain' },
    couchStateListener: vi.fn().mockReturnValue(of([]))
  };

  const userServiceMock = {
    get: vi.fn().mockReturnValue({ _id: 'user_1', isUserAdmin: true, name: 'user' }),
    shelf: { courseIds: [] },
    shelfChange$: new Subject(),
    countInShelf: vi.fn().mockReturnValue({ inShelf: 0, notInShelf: 0 })
  };

  beforeEach(() => {
    vi.clearAllMocks();
    userServiceMock.shelf = { courseIds: [ '1' ] };
    TestBed.configureTestingModule({
      imports: [
        CoursesComponent, FormErrorMessagesComponent
      ],
      providers: [
        CouchService,
        { provide: DialogsListService, useValue: dialogsListServiceMock },
        { provide: DialogsFormService, useValue: dialogsFormServiceMock },
        { provide: CoursesService, useValue: coursesServiceMock },
        PlanetMessageService,
        { provide: UserService, useValue: userServiceMock },
        { provide: SyncService, useValue: { getReplicationState: vi.fn().mockReturnValue(of({})) } },
        { provide: StateService, useValue: stateServiceMock },
        { provide: DialogsLoadingService, useValue: { start: vi.fn(), stop: vi.fn() } },
        { provide: DialogGuardService, useValue: { open: vi.fn(), isActive: vi.fn().mockReturnValue(false) } },
        { provide: TagsService, useValue: { updateManyTags: vi.fn().mockReturnValue(of({})), getTags: vi.fn().mockReturnValue(of([])) } },
        { provide: SearchService, useValue: { recordSearch: vi.fn() } },
        DeviceInfoService,
        { provide: CertificationsService, useValue: certificationsServiceMock },
        { provide: SubmissionsService, useValue: { attemptedTests: () => of(new Set()) } },
        { provide: MatDialog, useValue: dialogMock },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: { parent: {}, myCourses: false },
              paramMap: { get: () => null }
            },
            paramMap: of({ get: () => null })
          }
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    });
    fixture = TestBed.createComponent(CoursesComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('reports a failed course load until a later load succeeds', () => {
    const updates = new Subject<any>();
    stateServiceMock.couchStateListener.mockReturnValueOnce(updates);
    const showAlert = vi.spyOn(TestBed.inject(PlanetMessageService), 'showAlert');
    component.ngOnInit();

    updates.next({ planetField: 'local', failed: true });
    expect(component.loadFailed).toBe(false);

    updates.next({ planetField: 'parent', failed: true });
    updates.next({ planetField: 'parent', failed: true });
    expect(component.loadFailed).toBe(true);
    expect(showAlert).toHaveBeenCalledOnce();

    updates.next({ planetField: 'parent' });
    expect(component.loadFailed).toBe(false);
  });

  it('follows the collections in the url, so a plain Courses link clears them', () => {
    const params = new BehaviorSubject(convertToParamMap({ collections: 'a_,_b' }));
    Object.assign(TestBed.inject(ActivatedRoute), { paramMap: params });
    const tags = [ { _id: 'a', name: 'A' }, { _id: 'b', name: 'B' } ];
    Object.assign(TestBed.inject(TagsService), { getTags: () => of(tags), findTag: (id: string) => tags.find(tag => tag._id === id) });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    component.ngOnInit();
    expect(component.tagFilter.value).toEqual([ 'a', 'b' ]);

    params.next(convertToParamMap({}));
    expect(component.tagFilter.value).toEqual([]);
  });

  it('creates a single-course leave request only after confirmation', () => {
    component.courseToggle('1', 'resign');

    const dialogData = dialogMock.open.mock.calls[0][1].data;
    expect(dialogData.displayName).toBe('Course 1');
    expect(coursesServiceMock.getCourseNameFromId).toHaveBeenCalledWith('1', component.parent);
    expect(coursesServiceMock.courseResignAdmission).not.toHaveBeenCalled();

    dialogData.okClick.request.subscribe();

    expect(coursesServiceMock.courseResignAdmission).toHaveBeenCalledWith('1', 'resign', 'Course 1');
  });

  it('confirms bulk removal for enrolled selections only', () => {
    component.courses.data = [
      { _id: '1', doc: { steps: [] } },
      { _id: '2', doc: { steps: [ {} ] }, progress: [] }
    ];

    component.enrollLeaveToggle([ '1', '2' ], 'remove');

    const dialogData = dialogMock.open.mock.calls[0][1].data;
    expect(dialogData.amount).toBe('single');
    expect(dialogData.count).toBe(1);
    expect(dialogData.displayName).toBe('Course 1');
    expect(coursesServiceMock.courseAdmissionMany).not.toHaveBeenCalled();

    dialogData.okClick.request.subscribe();

    expect(coursesServiceMock.courseAdmissionMany).toHaveBeenCalledWith([ '1' ], 'remove', component.parent);
  });

  it('uses the parent catalog when enrolling in a parent course', () => {
    component.parent = true;
    component.courses.data = [ { _id: '1', doc: { steps: [ {} ] }, progress: [] } ];

    component.enrollLeaveToggle([ '1' ], 'add');

    expect(coursesServiceMock.courseAdmissionMany).toHaveBeenCalledWith([ '1' ], 'add', true);
  });

  it('loads a parent course cover from the parent', () => {
    const course = { _id: 'c1', coverFileName: 'cover.webp' };

    component.parent = false;
    expect(component.coverImageUrl(course)).toBe(`${environment.couchAddress}/courses/c1/cover.webp`);
    component.parent = true;
    expect(component.coverImageUrl(course)).toBe(`${environment.parentProtocol}://parent.domain/courses/c1/cover.webp`);
  });

  it('reassigns the course table when the shelf changes', () => {
    component.courses.data = [ { _id: '1', doc: {} } ];
    const previousData = component.courses.data;

    userServiceMock.shelf = { courseIds: [ '1' ] };
    userServiceMock.shelfChange$.next(userServiceMock.shelf);

    expect(component.courses.data).not.toBe(previousData);
    expect((component.courses.data[0] as { admission: boolean }).admission).toBe(true);
  });

  it('filters the list by course title and shows every course again once the search is cleared', () => {
    component.ngOnInit();
    component.courses.data = [
      { _id: '1', doc: { courseTitle: 'OLE Test 1' }, tags: [] },
      { _id: '2', doc: { courseTitle: 'Git Quiz' }, tags: [] }
    ];

    component.titleSearch = 'git';
    expect(component.courses.filteredData.map((course: any) => course._id)).toEqual([ '2' ]);

    component.titleSearch = '';
    expect(component.courses.filteredData.map((course: any) => course._id)).toEqual([ '1', '2' ]);
  });

  it('sets completion and certification flags using distinct passed steps', () => {
    component.certifications = [ { courseIds: [ 'c1' ] } ];
    const courses = [
      {
        _id: 'c1',
        doc: { steps: [ {}, {} ] },
        progress: [
          { userId: 'user_1', stepNum: 1, passed: true },
          { userId: 'user_1', stepNum: 1, passed: true }
        ]
      },
      {
        _id: 'c2',
        doc: { steps: [ {}, {} ] },
        progress: [
          { userId: 'user_1', stepNum: 1, passed: true },
          { userId: 'user_1', stepNum: 1, passed: true },
          { userId: 'user_1', stepNum: 2, passed: true }
        ]
      },
      {
        _id: 'c3', doc: { steps: [ {}, {} ] },
        progress: [
          { userId: 'user_1', stepNum: 1, passed: true },
          { userId: 'user_1', stepNum: 3, passed: true }
        ]
      },
      { _id: 'c4', doc: { steps: [] }, progress: [] }
    ];

    const result = component.setupList(courses, [ 'c1' ]);
    expect(result[0]).toMatchObject({ inCertification: true, isCompleted: false });
    expect(result[1]).toMatchObject({ inCertification: false, isCompleted: true });
    expect(result[2]).toMatchObject({ inCertification: false, isCompleted: false });
    expect(result[3]).toMatchObject({ inCertification: false, isCompleted: false });
    expect(certificationsServiceMock.isCourseCompleted).toHaveBeenCalledTimes(3);
  });

  it('names the certifications that require a course in its delete confirmation', () => {
    (TestBed.inject(DialogGuardService) as any).open.mockImplementation((key, work) => work());
    dialogMock.open.mockReturnValue({ afterClosed: () => of(undefined) });
    certificationsServiceMock.certificationsRequiring.mockReturnValueOnce(of([ { name: 'Health <b>' } ]));

    component.deleteClick({ _id: 'c1', _rev: '1', courseTitle: 'Course' });

    expect(certificationsServiceMock.certificationsRequiring).toHaveBeenCalledWith([ 'c1' ]);
    expect(dialogMock.open.mock.lastCall[1].data.extraMessage).toBe('Required by certifications: Health &lt;b>');

    certificationsServiceMock.certificationsRequiring.mockReturnValueOnce(throwError(() => new Error('failed')));

    component.deleteClick({ _id: 'c1', _rev: '1', courseTitle: 'Course' });

    expect(dialogMock.open.mock.lastCall[1].data.extraMessage).toBe('Could not check whether certifications require this.');
    dialogMock.open.mockReturnValue(dialogRefMock);
  });

  it('removes a deleted course from the list and alerts when the delete fails', () => {
    (TestBed.inject(DialogGuardService) as any).open.mockImplementation((key, work) => work());
    const deleteDialogRef = { afterClosed: () => of(undefined), close: vi.fn() };
    dialogMock.open.mockReturnValueOnce(deleteDialogRef).mockReturnValueOnce(deleteDialogRef);
    certificationsServiceMock.certificationsRequiring.mockReturnValueOnce(of([])).mockReturnValueOnce(of([]));
    const planetMessageService = TestBed.inject(PlanetMessageService);
    const showMessage = vi.spyOn(planetMessageService, 'showMessage');
    const showAlert = vi.spyOn(planetMessageService, 'showAlert');
    const httpMock = TestBed.inject(HttpTestingController);
    component.courses.data = [ { _id: 'c1', doc: {} }, { _id: 'c2', doc: {} } ];

    component.deleteClick({ _id: 'c1', _rev: '1', courseTitle: 'Course' });
    let { okClick } = dialogMock.open.mock.lastCall[1].data;
    okClick.request.subscribe(okClick.onNext, okClick.onError);
    httpMock.expectOne(req => req.method === 'DELETE' && req.url.endsWith('/courses/c1?rev=1')).flush({ id: 'c1' });

    expect(component.courses.data.map((course: any) => course._id)).toEqual([ 'c2' ]);
    expect(showMessage).toHaveBeenCalledWith('Course deleted: Course');

    component.deleteClick({ _id: 'c2', _rev: '1', courseTitle: 'Other' });
    ({ okClick } = dialogMock.open.mock.lastCall[1].data);
    okClick.request.subscribe(okClick.onNext, okClick.onError);
    httpMock.expectOne(req => req.method === 'DELETE' && req.url.endsWith('/courses/c2?rev=1'))
      .flush(null, { status: 500, statusText: 'Server Error' });

    expect(component.courses.data.map((course: any) => course._id)).toEqual([ 'c2' ]);
    expect(showAlert).toHaveBeenCalledWith('There was a problem deleting this course.');
    httpMock.verify();
  });
});
