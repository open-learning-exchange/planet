import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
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

import { CoursesService } from '../courses/courses.service';
import { TeamsService } from '../teams/teams.service';
import { ResourcesComponent } from './resources.component';
import { ResourcesService } from './resources.service';

describe('ResourcesComponent', () => {
  let component: ResourcesComponent;
  let fixture: ComponentFixture<ResourcesComponent>;
  let couchService: CouchService;
  let planetMessageService: PlanetMessageService;

  const teamsServiceMock = { removeResourceLinks: vi.fn() };
  const resourcesServiceMock = { requestResourcesUpdate: vi.fn() };
  const resource = { _id: 'res-1', _rev: '1-a', doc: { title: 'Resource 1' } };

  const runDelete = ({ request, onNext, onError }) => request.subscribe({ next: onNext, error: onError });

  beforeEach(() => {
    vi.clearAllMocks();
    teamsServiceMock.removeResourceLinks.mockReturnValue(of(undefined));
    TestBed.configureTestingModule({
      imports: [ ResourcesComponent ],
      providers: [
        CouchService,
        PlanetMessageService,
        { provide: TeamsService, useValue: teamsServiceMock },
        { provide: ResourcesService, useValue: resourcesServiceMock },
        { provide: CoursesService, useValue: {} },
        { provide: DialogsListService, useValue: {} },
        { provide: UserService, useValue: { get: vi.fn().mockReturnValue({}) } },
        { provide: SyncService, useValue: {} },
        { provide: StateService, useValue: { configuration: { planetType: 'community', code: 'here' } } },
        { provide: DialogsLoadingService, useValue: { start: vi.fn(), stop: vi.fn() } },
        { provide: DialogGuardService, useValue: {} },
        { provide: TagsService, useValue: {} },
        { provide: SearchService, useValue: {} },
        DeviceInfoService,
        { provide: MatDialog, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { data: { parent: false } } } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    });
    fixture = TestBed.createComponent(ResourcesComponent);
    component = fixture.componentInstance;
    component.deleteDialog = { close: vi.fn() };
    couchService = TestBed.inject(CouchService);
    planetMessageService = TestBed.inject(PlanetMessageService);
  });

  it('removes the team links after deleting one resource', () => {
    vi.spyOn(couchService, 'delete').mockReturnValue(of({ ok: true, id: 'res-1' }));
    const showMessage = vi.spyOn(planetMessageService, 'showMessage');

    runDelete(component.deleteResource(resource));

    expect(couchService.delete).toHaveBeenCalledWith('resources/res-1?rev=1-a');
    expect(teamsServiceMock.removeResourceLinks).toHaveBeenCalledWith([ 'res-1' ]);
    expect(showMessage).toHaveBeenCalledWith('You have deleted resource: Resource 1');
  });

  it('removes the team links only for the resources the bulk delete saved', () => {
    vi.spyOn(couchService, 'post').mockReturnValue(of([ { id: 'res-1', ok: true }, { id: 'res-2', error: 'conflict' } ]));

    runDelete(component.deleteResources([ resource, { _id: 'res-2', _rev: '1-b' } ]));

    expect(teamsServiceMock.removeResourceLinks).toHaveBeenCalledWith([ 'res-1' ]);
    expect(component.deleteDialog.close).toHaveBeenCalled();
  });

  it('leaves the team links alone when the resource delete fails', () => {
    vi.spyOn(couchService, 'delete').mockReturnValue(throwError(() => new Error('conflict')));
    const showAlert = vi.spyOn(planetMessageService, 'showAlert');

    runDelete(component.deleteResource(resource));

    expect(teamsServiceMock.removeResourceLinks).not.toHaveBeenCalled();
    expect(showAlert).toHaveBeenCalledWith('There was a problem deleting this resource.');
  });

  it('still finishes the delete when the team links fail, with its own alert instead of the success message', () => {
    vi.spyOn(couchService, 'delete').mockReturnValue(of({ ok: true, id: 'res-1' }));
    teamsServiceMock.removeResourceLinks.mockReturnValue(throwError(() => new Error('conflict')));
    const showAlert = vi.spyOn(planetMessageService, 'showAlert');
    const showMessage = vi.spyOn(planetMessageService, 'showMessage');

    runDelete(component.deleteResource(resource));

    expect(showMessage).not.toHaveBeenCalled();
    expect(showAlert).toHaveBeenCalledOnce();
    expect(showAlert).toHaveBeenCalledWith('Deleted, but some team links could not be removed.');
    expect(component.deleteDialog.close).toHaveBeenCalled();
  });
});
