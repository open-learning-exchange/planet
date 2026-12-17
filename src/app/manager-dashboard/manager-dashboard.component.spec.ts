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

  it('saves each course and its test once, then reports and closes once', () => {
    const course = (name: string) => ({ _id: name, sendOnAccept: true, steps: [ { exam: { _id: `${name}-test` } } ] });
    const showMessage = vi.spyOn(TestBed.inject(PlanetMessageService), 'showMessage').mockImplementation(() => {});
    component.dialogRef = { close: vi.fn() } as any;
    couchServiceMock.post.mockClear();

    component.sendOnAcceptOkClick('courses', [ course('kept'), course('removed') ])([ course('kept') ]);

    const saved = (db: string) => couchServiceMock.post.mock.calls.filter(([ url ]) => url === `${db}/_bulk_docs`)
      .flatMap(([ , { docs } ]) => docs.map(({ _id, sendOnAccept }) => [ _id, sendOnAccept ]));
    expect(saved('courses')).toEqual([ [ 'kept', true ], [ 'removed', false ] ]);
    expect(saved('exams')).toEqual([ [ 'kept-test', true ], [ 'removed-test', false ] ]);
    expect(showMessage).toHaveBeenCalledTimes(1);
    expect(component.dialogRef.close).toHaveBeenCalledTimes(1);
  });

  it('keeps a removed course on the list when its test can not be saved', () => {
    const course = { _id: 'removed', sendOnAccept: true, steps: [ { exam: { _id: 'removed-test' } } ] };
    const sent: string[] = [];
    couchServiceMock.post.mockImplementation((url: string) => defer(() => {
      sent.push(url);
      return url === 'exams/_bulk_docs' ? throwError(() => 'offline') : of({});
    }));

    component.saveSendOnAccept('courses', [], [ course ]).subscribe({ error: () => {} });
    couchServiceMock.post.mockImplementation(() => of({ docs: [] }));

    expect(sent).toEqual([ 'resources/_bulk_docs', 'exams/_bulk_docs' ]);
  });
});
