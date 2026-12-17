import { of } from 'rxjs';
import { vi } from 'vitest';

import { ManagerService } from './manager.service';

describe('ManagerService', () => {
  it('counts the recent ratings of everyone but the admin without loading the users', () => {
    const couchService = { findAll: vi.fn(() => of([ { _id: 'r1' }, { _id: 'r2' } ])) };
    const reportsService = {
      getAdminActivities: vi.fn(() => of([])),
      getActivities: vi.fn(() => of({ rows: [ { key: 'local', value: 7 } ] })),
      mostRecentAdminActivities: vi.fn(() => ({}))
    };
    const service = new ManagerService(
      couchService as any, {} as any, { configuration: { code: 'local', adminName: 'admin@local' } } as any, reportsService as any
    );
    const logs = vi.fn();

    service.getLogs(5).subscribe(logs);

    expect(logs).toHaveBeenCalledWith({ resourceVisits: 7, ratings: 2 });
    expect(couchService.findAll).toHaveBeenCalledTimes(1);
    expect(couchService.findAll).toHaveBeenCalledWith('ratings', expect.objectContaining({
      selector: { createdOn: 'local', time: { $gt: 5 }, 'user.name': { $ne: 'admin' } }, fields: [ '_id' ]
    }));
  });

  it('uses the configuration saved after the service was created', () => {
    const couchService = { updateDocument: vi.fn(() => of({})) };
    const stateService = { configuration: {} };
    const service = new ManagerService(
      couchService as any, { get: () => ({ name: 'admin' }) } as any, stateService as any, {} as any
    );
    stateService.configuration = { code: 'local', parentCode: 'nation' };

    service.addAdminLog('sync');

    expect(couchService.updateDocument).toHaveBeenCalledWith(
      'admin_activities', expect.objectContaining({ createdOn: 'local', parentCode: 'nation' })
    );
  });
});
