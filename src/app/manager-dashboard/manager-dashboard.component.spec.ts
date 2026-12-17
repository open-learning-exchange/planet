import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { defer, of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { SyncService } from '@shared/database/sync.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';

import { ManagerDashboardComponent } from './manager-dashboard.component';
import { CoursesService } from '../courses/courses.service';
import { ConfigurationService } from '../configuration/configuration.service';
import { ManagerService } from './manager.service';

describe('ManagerDashboardComponent', () => {
  let component: ManagerDashboardComponent;
  let fixture: ComponentFixture<ManagerDashboardComponent>;

  const dialogsListServiceMock = {
    getListAndColumns: vi.fn().mockReturnValue(of({ tableData: [], columns: [] }))
  };

  const userServiceMock = {
    get: vi.fn().mockReturnValue({ isUserAdmin: true }),
    shelf: { _rev: 'shelf_rev' },
    userChange$: new Subject(),
    doesUserHaveRole: vi.fn().mockReturnValue(true),
    isBetaEnabled: vi.fn().mockReturnValue(true)
  };

  const stateServiceMock = {
    configuration: { planetType: 'nation', streaming: false, _id: 'config_id', parentDomain: 'parent.domain', code: 'planet_code' },
    couchStateListener: vi.fn().mockReturnValue(of([]))
  };

  const dialogsFormServiceMock = {
    confirm: vi.fn().mockReturnValue(of({})),
    openDialogsForm: vi.fn()
  };

  const couchServiceMock = {
    currentTime: vi.fn().mockReturnValue(of(Date.now())),
    get: vi.fn().mockReturnValue(of({})),
    post: vi.fn().mockReturnValue(of({ docs: [] })),
    findAll: vi.fn().mockReturnValue(of([])),
    currentTimeListener: vi.fn().mockReturnValue(of(Date.now()))
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ManagerDashboardComponent],
      providers: [
        { provide: HttpClient, useValue: HttpTestingController},
        { provide: ActivatedRoute, useValue: {} },
        { provide: DialogsListService, useValue: dialogsListServiceMock },
        { provide: DialogsFormService, useValue: dialogsFormServiceMock },
        { provide: UserService, useValue: userServiceMock },
        { provide: StateService, useValue: stateServiceMock },
        { provide: SyncService, useValue: { getReplicationState: vi.fn().mockReturnValue(of({})) } },
        { provide: CouchService, useValue: couchServiceMock },
        CoursesService,
        PlanetMessageService,
        ConfigurationService,
        {
          provide: ManagerService,
          useValue: {
            getLogs: vi.fn().mockReturnValue(of([])),
            getPushedList: vi.fn().mockReturnValue(of([])),
            getChildPlanets: vi.fn().mockReturnValue(of([])),
            getVersion: vi.fn().mockReturnValue(of('')),
            getApkLatestVersion: vi.fn().mockReturnValue(of({}))
          }
        },
        DialogGuardService,
        { provide: DialogsLoadingService, useValue: { start: vi.fn(), stop: vi.fn() } },
        { provide: MatDialog, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ManagerDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('send on accept', () => {
    const course = (name: string) => ({
      _id: name, _rev: '1', steps: [ { exam: { _id: `${name}-test`, _rev: '1' }, resources: [ { _id: 'shared' } ] } ]
    });
    let saved: Record<string, any[]>;
    let sent: string[];
    let failing: string;
    let showMessage: any;
    let showAlert: any;

    beforeEach(() => {
      saved = {
        courses: [ { ...course('kept'), sendOnAccept: true }, { ...course('removed'), sendOnAccept: true } ],
        exams: [ 'kept-test', 'removed-test' ].map(_id => ({ _id, _rev: '2', name: _id, sendOnAccept: true })),
        resources: [ { _id: 'shared', _rev: '3', tags: [ 'tag' ] } ],
        tags: [ { _id: 'tag', _rev: '1' } ]
      };
      sent = [];
      failing = '';
      couchServiceMock.findAll.mockImplementation((db: string, { selector }: any) =>
        of(saved[db].filter(({ _id }) => selector._id.$in.includes(_id))));
      couchServiceMock.post.mockImplementation((url: string, { docs }: any) => defer(() => {
        const db = url.split('/')[0];
        sent.push(db);
        if (db === failing) {
          return throwError(() => 'offline');
        }
        docs.forEach(doc => {
          const index = saved[db].findIndex(({ _id, _rev }) => _id === doc._id && _rev === doc._rev);
          if (index > -1) {
            saved[db][index] = doc;
          }
        });
        return of([]);
      }));
      const planetMessageService = TestBed.inject(PlanetMessageService);
      showMessage = vi.spyOn(planetMessageService, 'showMessage').mockImplementation(() => {});
      showAlert = vi.spyOn(planetMessageService, 'showAlert').mockImplementation(() => {});
      component.dialogRef = { close: vi.fn() } as any;
    });

    afterEach(() => {
      couchServiceMock.findAll.mockImplementation(() => of([]));
      couchServiceMock.post.mockImplementation(() => of({ docs: [] }));
    });

    const save = () => component.sendOnAcceptOkClick('courses', saved.courses)([ saved.courses[0] ]);
    const flags = (db: string) => saved[db].map(({ _id, sendOnAccept }) => [ _id, sendOnAccept ]);

    it('updates the saved tests and resources rather than the copies inside the course', () => {
      save();

      expect(flags('courses')).toEqual([ [ 'kept', true ], [ 'removed', false ] ]);
      expect(flags('exams')).toEqual([ [ 'kept-test', true ], [ 'removed-test', false ] ]);
      expect(flags('resources')).toEqual([ [ 'shared', true ] ]);
      expect(flags('tags')).toEqual([ [ 'tag', true ] ]);
      expect(saved.exams[0].name).toBe('kept-test');
    });

    it('saves each database once, the courses last, then reports and closes once', () => {
      save();

      expect(sent).toEqual([ 'tags', 'resources', 'exams', 'courses' ]);
      expect(showMessage).toHaveBeenCalledTimes(1);
      expect(component.dialogRef.close).toHaveBeenCalledTimes(1);
    });

    it('keeps the dialog and the removed course when its test can not be saved', () => {
      failing = 'exams';

      save();

      expect(sent).not.toContain('courses');
      expect(showAlert).toHaveBeenCalledTimes(1);
      expect(showMessage).not.toHaveBeenCalled();
      expect(component.dialogRef.close).not.toHaveBeenCalled();
    });
  });
});
