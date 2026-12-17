import { EMPTY, of, Subject, throwError } from 'rxjs';

import { UserService } from '@shared/auth/user.service';
import { SyncDirective } from './sync.directive';

describe('SyncDirective loading', () => {
  let couchService: any;
  let syncService: any;
  let planetMessageService: any;
  let dialogsLoadingService: any;
  let directive: SyncDirective;

  beforeEach(() => {
    couchService = {
      findAll: vi.fn().mockReturnValue(of([])),
      get: vi.fn().mockReturnValue(of({})),
      post: vi.fn().mockReturnValue(of({})),
      bulkDocs: vi.fn().mockReturnValue(of({}))
    };
    syncService = {
      replicatorId: vi.fn(),
      deleteReplicators: vi.fn().mockReturnValue(of({})),
      replicatorsArrayWithTags: vi.fn().mockReturnValue(of([])),
      openPasswordConfirmation: vi.fn().mockReturnValue(of({ name: 'admin', password: 'secret' })),
      runReplicators: vi.fn().mockReturnValue(of([]))
    };
    planetMessageService = { showMessage: vi.fn() };
    dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    directive = new SyncDirective(
      couchService,
      new UserService(couchService, {} as any, {} as any),
      syncService,
      planetMessageService,
      { addAdminLog: vi.fn().mockReturnValue(of({})) } as any,
      { configuration: { code: 'local', parentCode: 'nation', parentDomain: 'nation.test' } } as any,
      { getDatabaseCount: vi.fn().mockReturnValue(of(0)) } as any,
      dialogsLoadingService
    );
  });

  it('ends the overlay and reports when updating replicator users fails', () => {
    couchService.post.mockReturnValue(throwError({ error: { reason: 'offline' } }));

    directive.runSyncClick();

    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('offline');
  });

  it('copies a user to the replica without credentials or attachment stubs', () => {
    const user = {
      _id: 'org.couchdb.user:ana', _rev: '3-a', name: 'ana', gender: 'female',
      derived_key: 'hash', salt: 'salt', iterations: 10, password_scheme: 'pbkdf2', key: 'k', iv: 'v',
      _attachments: { 'img.png': { stub: true } }
    };

    expect(directive.createReplicatorUserDocs([ user ])).toEqual([
      { _id: 'ana@local', couchId: user._id, planetCode: 'local', name: 'ana', gender: 'female' }
    ]);
  });

  describe('writing users', () => {
    const user = (name: string, fields = {}) => ({ _id: `org.couchdb.user:${name}`, _rev: '3-a', name, roles: [ 'learner' ], ...fields });
    const replica = (name: string, fields = {}) => ({
      _id: `${name}@local`, _rev: '1-b', couchId: `org.couchdb.user:${name}`, planetCode: 'local', name, roles: [ 'learner' ], ...fields
    });
    const syncWith = (dbs: Record<string, any[]>) => {
      couchService.findAll.mockImplementation((db: string, query: any, opts: any) => of((opts?.domain ? dbs.nation : dbs[db]) || []));
      directive.runSyncClick();
      return { members: couchService.post.mock.calls[0][1].docs, nationUsers: couchService.bulkDocs.mock.calls[0][1] };
    };

    it('writes nothing when no user changed', () => {
      const { members, nationUsers } = syncWith({
        _users: [ user('ana', { _rev: '4-c', salt: 'new', _attachments: { img: { stub: true } } }) ],
        replicator_users: [ replica('ana') ],
        nation: [ user('leader', { _attachments: { img: { stub: true } } }) ],
        parent_users: [ user('leader', { _rev: '1-b' }) ]
      });

      expect(members).toEqual([]);
      expect(nationUsers).toEqual([]);
    });

    it('writes only the members that changed, joined or left', () => {
      const { members } = syncWith({
        _users: [ user('ana'), user('ben', { gender: 'male' }), user('cleo') ],
        replicator_users: [ replica('ana'), replica('ben', { email: 'cleared@test' }), replica('gone') ]
      });

      expect(members).toEqual([
        { _id: 'gone@local', _rev: '1-b', _deleted: true },
        replica('ben', { gender: 'male' }),
        replica('cleo', { _rev: undefined })
      ]);
    });

    it('keeps credentials out of the nation users and clears saved ones', () => {
      const { nationUsers } = syncWith({
        nation: [ user('ana', { salt: 'a', derived_key: 'b' }), user('ben', { salt: 'a', derived_key: 'b' }) ],
        parent_users: [ user('ana', { _rev: '1-b', salt: 'a', derived_key: 'b' }) ]
      });

      expect(nationUsers).toEqual([ user('ana', { _rev: '1-b' }), user('ben', { _rev: undefined }) ]);
    });

    it('writes a user whose removed role left a repeated learner role', () => {
      const { members, nationUsers } = syncWith({
        _users: [ user('ana', { roles: [ 'learner', 'learner' ] }) ],
        replicator_users: [ replica('ana', { roles: [ 'learner', 'leader' ] }) ],
        nation: [ user('ben', { roles: [ 'learner', 'learner' ] }) ],
        parent_users: [ user('ben', { _rev: '1-b', roles: [ 'learner', 'leader' ] }) ]
      });

      expect(members).toEqual([ replica('ana', { roles: [ 'learner', 'learner' ] }) ]);
      expect(nationUsers).toEqual([ user('ben', { _rev: '1-b', roles: [ 'learner', 'learner' ] }) ]);
    });

    it('writes only the nation users that changed, joined or left', () => {
      const { nationUsers } = syncWith({
        nation: [ user('ana'), user('ben', { gender: 'male' }), user('cleo') ],
        parent_users: [ user('ana', { _rev: '1-b' }), user('ben', { _rev: '1-b' }), user('gone', { _rev: '1-b' }) ]
      });

      expect(nationUsers).toEqual([
        { _id: 'org.couchdb.user:gone', _rev: '1-b', _deleted: true },
        user('ben', { _rev: '1-b', gender: 'male' }),
        user('cleo', { _rev: undefined })
      ]);
    });

    it('stops the sync and reports when saving the nation users fails', () => {
      couchService.bulkDocs.mockReturnValue(throwError({ error: { reason: 'disk full' } }));

      directive.runSyncClick();

      expect(planetMessageService.showMessage).toHaveBeenCalledWith('disk full');
      expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
      expect(syncService.openPasswordConfirmation).not.toHaveBeenCalled();
      expect(syncService.deleteReplicators).not.toHaveBeenCalled();
    });
  });

  it('keeps the replicators when the password prompt is cancelled', () => {
    syncService.openPasswordConfirmation.mockReturnValue(EMPTY);

    directive.runSyncClick();

    expect(syncService.deleteReplicators).not.toHaveBeenCalled();
    expect(syncService.runReplicators).not.toHaveBeenCalled();
  });

  it('deletes the replicators as they are once the password is confirmed, then starts the new ones', () => {
    const confirmed = new Subject();
    const replicator = { _id: 'courses_pull_1', _rev: '1-a', _replication_state: 'completed' };
    let saved = { ...replicator };
    couchService.findAll.mockImplementation((db: string) => of(db === '_replicator' ? [ saved ] : []));
    syncService.openPasswordConfirmation.mockReturnValue(confirmed);

    directive.runSyncClick();
    saved = { ...replicator, _rev: '2-b' };
    confirmed.next({ name: 'admin', password: 'secret' });

    expect(syncService.deleteReplicators).toHaveBeenCalledWith([ { ...replicator, _rev: '2-b', _deleted: true } ]);
    expect(syncService.deleteReplicators.mock.invocationCallOrder[0]).toBeLessThan(syncService.runReplicators.mock.invocationCallOrder[0]);
  });

  it('ends the overlay and reports when sync fails before the password prompt', () => {
    syncService.replicatorsArrayWithTags.mockReturnValue(throwError({ error: { reason: 'offline' } }));

    directive.runSyncClick();

    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('offline');
  });

  it('ends the overlay and reports when a tags request fails without an error', () => {
    syncService.replicatorsArrayWithTags.mockReturnValue(EMPTY);

    directive.runSyncClick();

    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('Sync could not start, please try again');
    expect(syncService.openPasswordConfirmation).not.toHaveBeenCalled();
  });

  it('ends the overlay once when the password is rejected', () => {
    syncService.openPasswordConfirmation.mockReturnValue(throwError('rejected'));

    directive.runSyncClick();

    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
  });
});
