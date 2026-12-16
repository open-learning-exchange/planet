import { NEVER, Observable, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { UsersService } from './users.service';

describe('UsersService notifications', () => {
  it('routes role notifications through the recipient planet and stable CouchDB ID', () => {
    const notificationsService = {
      sendNotificationToUser: vi.fn().mockReturnValue(of({}))
    };
    const service = new UsersService(
      { datePlaceholder: 'now' } as any,
      {} as any,
      { couchStateListener: () => NEVER } as any,
      {} as any,
      notificationsService as any
    );

    service.sendNotifications({
      _id: 'alex@community-c',
      couchId: 'org.couchdb.user:alex',
      planetCode: 'community-c'
    }).subscribe();

    expect(notificationsService.sendNotificationToUser).toHaveBeenCalledWith({
      user: 'org.couchdb.user:alex',
      userPlanetCode: 'community-c',
      message: 'You were assigned a new role',
      link: '/myDashboard',
      type: 'newRole',
      priority: 1,
      status: 'unread',
      time: 'now'
    });
  });

  it('cleans associated and code-less task identities when deleting users', () => {
    const couchService = {
      datePlaceholder: 'now',
      get: vi.fn().mockReturnValue(of({ _rev: '1-shelf' })),
      delete: vi.fn().mockReturnValue(of({})),
      findAll: vi.fn().mockReturnValue(of([])),
      bulkDocs: vi.fn().mockReturnValue(of([]))
    };
    const tasksService = { removeAssigneeFromTasks: vi.fn().mockReturnValue(of([])) };
    const service = new UsersService(
      couchService as any,
      {} as any,
      { configuration: { code: 'planet-a' }, couchStateListener: () => NEVER } as any,
      tasksService as any,
      {} as any
    );

    service.deleteUser({
      _id: 'org.couchdb.user:alex@planet-b',
      couchId: 'org.couchdb.user:alex',
      _rev: '1-user',
      name: 'alex',
      planetCode: 'planet-b',
      requestId: 'request-1'
    }).subscribe();

    expect(tasksService.removeAssigneeFromTasks).toHaveBeenCalledWith(
      'org.couchdb.user:alex',
      [ 'planet-b', 'planet-a' ]
    );

    tasksService.removeAssigneeFromTasks.mockClear();
    service.deleteUser({
      _id: 'org.couchdb.user:legacy',
      _rev: '1-user',
      name: 'legacy'
    }).subscribe();

    expect(tasksService.removeAssigneeFromTasks).toHaveBeenCalledWith(
      'org.couchdb.user:legacy',
      undefined
    );
  });
});

describe('UsersService community account deletion', () => {
  const registration = { _id: 'request-1', _rev: '2-reg', adminName: 'admin@planet-b' };

  const deleteAssociatedUser = (name: string, registrationResult: Observable<any> = of(registration)) => {
    const order: string[] = [];
    const couchService = {
      get: vi.fn().mockImplementation((db: string) =>
        db.startsWith('communityregistrationrequests/') ? registrationResult : of({ _rev: '1-shelf' })),
      delete: vi.fn().mockImplementation((db: string) => {
        order.push(db);
        return of({});
      }),
      findAll: vi.fn().mockReturnValue(of([])),
      bulkDocs: vi.fn().mockReturnValue(of([]))
    };
    const service = new UsersService(
      couchService as any,
      {} as any,
      { configuration: { code: 'nation' }, couchStateListener: () => NEVER } as any,
      { removeAssigneeFromTasks: vi.fn().mockReturnValue(of([])) } as any,
      {} as any
    );
    service.deleteUser({ _id: 'org.couchdb.user:' + name, _rev: '1-user', name, requestId: 'request-1' }).subscribe();
    return order;
  };

  it('disconnects the community by deleting its registration before its registered admin', () => {
    expect(deleteAssociatedUser('admin@planet-b')).toEqual([
      'communityregistrationrequests/request-1?rev=2-reg',
      '_users/org.couchdb.user:admin@planet-b?rev=1-user',
      'shelf/org.couchdb.user:admin@planet-b?rev=1-shelf'
    ]);
  });

  it('keeps the registration when deleting a promoted admin of the community', () => {
    expect(deleteAssociatedUser('ops@planet-b')).toEqual([
      '_users/org.couchdb.user:ops@planet-b?rev=1-user',
      'shelf/org.couchdb.user:ops@planet-b?rev=1-shelf'
    ]);
  });

  it('still deletes a promoted admin left behind after its community was deleted', () => {
    expect(deleteAssociatedUser('ops@planet-b', throwError({ status: 404 }))).toEqual([
      '_users/org.couchdb.user:ops@planet-b?rev=1-user',
      'shelf/org.couchdb.user:ops@planet-b?rev=1-shelf'
    ]);
  });
});

describe('UsersService promoteToAdmin', () => {
  it('promotes with local writes only', () => {
    const couchService = { put: vi.fn().mockReturnValue(of({})), delete: vi.fn().mockReturnValue(of({})) };
    const service = new UsersService(
      couchService as any,
      {} as any,
      { couchStateListener: () => NEVER } as any,
      {} as any,
      {} as any
    );
    const user = {
      _id: 'org.couchdb.user:alex', _rev: '1-user', name: 'alex', roles: [ 'learner' ],
      password_scheme: 'pbkdf2', derived_key: 'key', salt: 'salt', iterations: 10
    };
    let promoted = false;

    service.promoteToAdmin(user).subscribe(() => promoted = true);

    expect(promoted).toBe(true);
    expect(couchService.put).toHaveBeenCalledWith('_node/nonode@nohost/_config/admins/alex', '-pbkdf2-key,salt,10');
    expect(couchService.put).toHaveBeenCalledWith(
      '_users/org.couchdb.user:alex', expect.objectContaining({ isUserAdmin: true, roles: [], oldRoles: [ 'learner' ] })
    );
    expect(couchService.delete).toHaveBeenCalledWith('tablet_users/org.couchdb.user:alex?rev=1-user');
  });
});

describe('UsersService admin roles', () => {
  const createService = (couchService) => new UsersService(
    couchService as any,
    {} as any,
    { configuration: { code: 'planet-a', parentDomain: 'nation' }, couchStateListener: () => NEVER } as any,
    {} as any,
    { sendNotificationToUser: vi.fn().mockReturnValue(of({})) } as any
  );

  it('demotes without reaching the parent', () => {
    const couchService = { put: vi.fn().mockReturnValue(of({})), delete: vi.fn().mockReturnValue(of({})), findAll: vi.fn() };
    let demoted = false;

    createService(couchService).demoteFromAdmin({ name: 'alex', roles: [], oldRoles: [ 'learner' ] }).subscribe(() => demoted = true);

    expect(demoted).toBe(true);
    expect(couchService.findAll).not.toHaveBeenCalled();
  });

  it('does not grant server admin when the user write fails', () => {
    const couchService = { put: vi.fn().mockReturnValue(throwError(() => ({ status: 409 }))), delete: vi.fn() };

    createService(couchService).promoteToAdmin({ name: 'alex', roles: [ 'learner' ] }).subscribe({ error: () => {} });

    expect(couchService.put).toHaveBeenCalledTimes(1);
    expect(couchService.put).toHaveBeenCalledWith('_users/org.couchdb.user:alex', expect.anything());
  });

  it('refuses to restore roles once the member was deactivated', () => {
    const couchService = { get: vi.fn().mockReturnValue(of({ _rev: '3-off', name: 'alex', roles: [] })), put: vi.fn() };
    let failed = false;

    createService(couchService).restoreRoles({ name: 'alex', roles: [ 'learner', 'manager' ] }).subscribe({ error: () => failed = true });

    expect(failed).toBe(true);
    expect(couchService.put).not.toHaveBeenCalled();
  });

  it('restores roles onto the latest revision of the user', () => {
    const couchService = {
      datePlaceholder: 'now',
      get: vi.fn().mockReturnValue(of({ _id: 'org.couchdb.user:alex', _rev: '2-removed', name: 'alex', roles: [ 'learner' ] })),
      put: vi.fn().mockReturnValue(of({}))
    };
    const service = createService(couchService);
    vi.spyOn(service, 'requestUsers').mockImplementation(() => {});

    service.restoreRoles({ _rev: '1-user', name: 'alex', roles: [ 'learner', 'manager' ] }).subscribe();

    expect(couchService.put).toHaveBeenCalledWith(
      '_users/org.couchdb.user:alex', expect.objectContaining({ _rev: '2-removed', roles: [ 'learner', 'manager' ] })
    );
  });
});
