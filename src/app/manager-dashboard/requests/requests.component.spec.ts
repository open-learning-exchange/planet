import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute } from '@angular/router';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { CouchService } from '@shared/database/couchdb.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { UserService } from '@shared/auth/user.service';

import { RequestsComponent } from './requests.component';
import { ValidatorService } from '../../validators/validator.service';
import { ReportsService } from '../reports/reports.service';
import { ManagerService } from '../manager.service';

describe('RequestsComponent', () => {
  let component: RequestsComponent;
  let fixture: ComponentFixture<RequestsComponent>;

  const dialogsFormServiceMock = {
    confirm: vi.fn().mockReturnValue(of({})),
    openDialogsForm: vi.fn()
  };

  const dialogsListServiceMock = {
    getListAndColumns: vi.fn().mockReturnValue(of({ tableData: [], columns: [] }))
  };

  const stateServiceMock = {
    configuration: { planetType: 'nation' },
    couchStateListener: vi.fn().mockReturnValue(of([]))
  };

  const userServiceMock = {
    userChange$: new Subject(),
    doesUserHaveRole: vi.fn().mockReturnValue(true),
    get: vi.fn().mockReturnValue({ isUserAdmin: true })
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RequestsComponent, NoopAnimationsModule],
      providers: [
        CouchService,
        ValidatorService,
        { provide: DialogsFormService, useValue: dialogsFormServiceMock },
        { provide: DialogsListService, useValue: dialogsListServiceMock },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of({ get: () => '' })
          }
        },
        { provide: StateService, useValue: stateServiceMock },
        { provide: UserService, useValue: userServiceMock },
        PlanetMessageService,
        ReportsService,
        ManagerService,
        DeviceInfoService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting()
      ]
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(RequestsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps network panels in place while searching and hides networks without matches', () => {
    const planet = (name: string) => ({ doc: { _id: name, name, code: name, registrationRequest: 'accepted' } });
    component.data = [ planet('kibera'), planet('kisumu'), planet('xela') ];
    component.hubs = [
      { _id: 'kenya', name: 'Kenya', spokes: [ 'kibera', 'kisumu' ] },
      { _id: 'highlands', name: 'Highlands', spokes: [ 'xela' ] }
    ];
    component.shownStatusChange('accepted');
    fixture.detectChanges();
    const kenya = fixture.nativeElement.querySelector('mat-expansion-panel');

    component.requestListFilter('k');
    fixture.detectChanges();
    component.requestListFilter('ki');
    fixture.detectChanges();

    const titles = Array.from(fixture.nativeElement.querySelectorAll('mat-panel-title'), (title: HTMLElement) => title.textContent.trim());
    expect(titles).toEqual([ 'Kenya' ]);
    expect(fixture.nativeElement.querySelector('mat-expansion-panel')).toBe(kenya);
    expect(kenya.classList).toContain('mat-expanded');
  });

  it('offers View for a network whose planet still exists, even when a search does not match that planet', () => {
    const planet = (name: string) => ({ doc: { _id: name, name, code: name, registrationRequest: 'accepted' } });
    component.data = [ planet('nairobi'), planet('kibera') ];
    component.hubs = [
      { _id: 'kenya', name: 'Kenya', planetId: 'nairobi', spokes: [ 'kibera' ] },
      { _id: 'highlands', name: 'Highlands', planetId: 'deleted', spokes: [ 'kibera' ] }
    ];
    component.shownStatusChange('accepted');
    component.requestListFilter('kibera');
    fixture.detectChanges();

    const links = Array.from(fixture.nativeElement.querySelectorAll('mat-expansion-panel-header'), (header: HTMLElement) =>
      header.textContent.includes('View'));
    expect(links).toEqual([ true, false ]);
  });
});
