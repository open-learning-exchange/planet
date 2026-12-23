import { of, throwError } from 'rxjs';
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
      couchService as any, {} as any, { configuration: { code: 'local', adminName: 'admin@local' } } as any,
      reportsService as any, {} as any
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
      couchService as any, { get: () => ({ name: 'admin' }) } as any, stateService as any, {} as any, {} as any
    );
    stateService.configuration = { code: 'local', parentCode: 'nation' };

    service.addAdminLog('sync');

    expect(couchService.updateDocument).toHaveBeenCalledWith(
      'admin_activities', expect.objectContaining({ createdOn: 'local', parentCode: 'nation' })
    );
  });

  describe('planets', () => {
    const planet = (code: string) => ({ _id: `${code}-id`, code, name: code });
    const hubs = [ { name: 'Highlands', planetId: 'hub-id', spokes: [ 'xela', 'coban' ] } ];
    const nameDoc = { _id: 'name-1', docType: 'parentName', planetId: 'xela-id', name: 'Biblioteca Xela' };
    const docs = { communityregistrationrequests: [ planet('xela'), nameDoc, planet('hub'), planet('coban') ], hubs };
    let couchService: { findAll: ReturnType<typeof vi.fn> };
    let service: ManagerService;
    let messageService: { showAlert: ReturnType<typeof vi.fn> };
    const request = (db: string) => couchService.findAll.mock.calls.find(([ name ]) => name === db);

    beforeEach(() => {
      couchService = { findAll: vi.fn(db => of(docs[db] || [ { _id: 'log' } ])) };
      const configuration = { code: 'local', parentCode: 'nation', parentDomain: 'nation.org' };
      messageService = { showAlert: vi.fn() };
      service = new ManagerService(couchService as any, {} as any, { configuration } as any, {} as any, messageService as any);
    });

    it('loads every planet with its new name and without the name docs', () => {
      const result = vi.fn();
      service.loadPlanets().subscribe(result);

      expect(result).toHaveBeenCalledWith({
        planets: [ { doc: planet('xela'), nameDoc }, { doc: planet('hub') }, { doc: planet('coban') } ], hubs
      });
      expect(request('communityregistrationrequests')[1].selector).toEqual({ _id: { $gt: null } });
      expect(request('hubs')[2].domain).toBeUndefined();
    });

    it('asks for only the accepted planets of this planet', () => {
      service.loadPlanets({ acceptedOnly: true }).subscribe();

      expect(request('communityregistrationrequests')[1].selector.$or[0]).toEqual({ parentCode: 'local', registrationRequest: 'accepted' });
    });

    it('loads only the planets of a hub, from the parent planet', () => {
      const result = vi.fn();
      service.loadPlanets({ acceptedOnly: true, hubId: 'hub-id' }).subscribe(result);

      expect(result.mock.calls[0][0].planets.map(({ doc }) => doc.code)).toEqual([ 'xela', 'coban' ]);
      expect(request('communityregistrationrequests')[1].selector.$or[0].parentCode).toBe('nation');
      expect(request('communityregistrationrequests')[2]).toEqual({ domain: 'nation.org' });
      expect(request('hubs')[2]).toEqual({ domain: 'nation.org' });
    });

    it('loads no planets for a hub that no longer exists', () => {
      const result = vi.fn();
      service.loadPlanets({ hubId: 'deleted' }).subscribe(result);

      expect(result.mock.calls[0][0].planets).toEqual([]);
    });

    it('reads the myPlanet data of a hub\'s planets from the parent planet', () => {
      const result = vi.fn();
      service.loadChildMyPlanetData('apk_logs', { time: { $gte: '5' } }, 'hub-id').subscribe(result);

      expect(request('apk_logs')[1].selector).toEqual({ time: { $gte: '5' }, createdOn: { $in: [ 'xela', 'coban' ] } });
      expect(request('apk_logs')[2]).toEqual({ domain: 'nation.org' });
      expect(result.mock.calls[0][0].docs).toEqual([ { _id: 'log' } ]);
    });

    it('leaves a hub with only its own data, and says so, when the parent planet is unreachable', () => {
      couchService.findAll.mockReturnValue(throwError(() => new Error('offline')));
      const result = vi.fn();
      service.loadChildMyPlanetData('myplanet_activities', {}, 'hub-id').subscribe(result);

      expect(result).toHaveBeenCalledWith({ planets: [], docs: [] });
      expect(messageService.showAlert).toHaveBeenCalledTimes(1);
    });

    it('reports a failed load outside a hub to the page', () => {
      couchService.findAll.mockReturnValue(throwError(() => new Error('failed')));
      const error = vi.fn();
      service.loadChildMyPlanetData('apk_logs', {}).subscribe({ error });

      expect(error).toHaveBeenCalledTimes(1);
      expect(messageService.showAlert).not.toHaveBeenCalled();
    });

    it('needs no second read outside a hub, where the myPlanet data is already local', () => {
      const result = vi.fn();
      service.loadChildMyPlanetData('apk_logs', {}).subscribe(result);

      expect(request('apk_logs')).toBeUndefined();
      expect(result.mock.calls[0][0].docs).toEqual([]);
    });
  });
});
