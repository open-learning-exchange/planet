import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

import { RequestsTableComponent } from './requests-table.component';
import { ValidatorService } from '../../validators/validator.service';
import { ReportsService } from '../reports/reports.service';

describe('RequestsTableComponent', () => {
  const community = { _id: 'community-1', _rev: '1-a', name: 'kibera', code: 'kibera', adminName: 'admin@kibera' };
  const nameDocs = [
    { _id: 'name-1', _rev: '2-b', docType: 'parentName', planetId: 'community-1', name: 'Kibera Library' },
    { _id: 'name-2', _rev: '1-c', docType: 'parentName', planetId: 'community-2', name: 'Kisumu Library' }
  ];
  const couchService = {
    delete: vi.fn(),
    post: vi.fn(),
    findAll: vi.fn(),
    bulkDocs: vi.fn()
  };
  let component: RequestsTableComponent;

  beforeEach(() => {
    vi.clearAllMocks();
    couchService.delete.mockReturnValue(of({ ok: true }));
    couchService.post.mockReturnValue(of({ docs: [] }));
    couchService.findAll.mockImplementation((_db, { selector }) => of(
      nameDocs.filter(doc => doc.docType === selector.docType && doc.planetId === selector.planetId)
    ));
    couchService.bulkDocs.mockReturnValue(of([]));
    TestBed.configureTestingModule({
      imports: [ RequestsTableComponent ],
      providers: [
        { provide: CouchService, useValue: couchService },
        { provide: StateService, useValue: { configuration: { planetType: 'nation' } } },
        { provide: MatDialog, useValue: {} },
        { provide: DialogsFormService, useValue: {} },
        { provide: DialogsListService, useValue: {} },
        { provide: DialogsLoadingService, useValue: {} },
        { provide: PlanetMessageService, useValue: {} },
        { provide: ValidatorService, useValue: {} },
        { provide: ReportsService, useValue: {} }
      ]
    });
    component = TestBed.createComponent(RequestsTableComponent).componentInstance;
  });

  it('deletes only the name doc of the deleted community', () => {
    component.deleteCommunity(community).request.subscribe();

    expect(couchService.delete).toHaveBeenCalledWith('communityregistrationrequests/community-1?rev=1-a');
    expect(couchService.bulkDocs).toHaveBeenCalledTimes(1);
    expect(couchService.bulkDocs).toHaveBeenCalledWith('communityregistrationrequests', [ { ...nameDocs[0], _deleted: true } ]);
  });

  it('keeps the community when its name docs cannot be deleted', () => {
    couchService.bulkDocs.mockReturnValue(throwError(() => new Error('failed')));
    const error = vi.fn();
    component.deleteCommunity(community).request.subscribe({ error });

    expect(error).toHaveBeenCalledTimes(1);
    expect(couchService.delete).not.toHaveBeenCalled();
  });

  it('completes the delete for a community that was never renamed', () => {
    const next = vi.fn();
    component.deleteCommunity({ ...community, _id: 'community-3' }).request.subscribe(next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
