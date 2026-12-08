import { of } from 'rxjs';
import { vi } from 'vitest';

import { UserService } from './user.service';

describe('UserService.setUserAndShelf', () => {
  const credentials = { derived_key: 'dk', iterations: 10, password_scheme: 'pbkdf2', salt: 'salt' };
  const publicDoc = { _id: 'org.couchdb.user:ann', _rev: '1-a', name: 'ann', roles: [ 'learner' ] };

  const setup = (docs: any[]) => {
    const couchService = {
      post: vi.fn().mockReturnValue(of({ docs })),
      get: vi.fn().mockReturnValue(of(publicDoc)),
      put: vi.fn().mockReturnValue(of({ ok: true }))
    };
    const pouchAuthService = { logout: vi.fn().mockReturnValue(of([])) };
    const service = new UserService(couchService as any, { configuration: {} } as any, pouchAuthService as any);
    return { couchService, pouchAuthService, service };
  };

  it('reads the member\'s doc through _find, which the browser never answers from its cache', () => {
    const { couchService, service } = setup([ publicDoc ]);

    service.setUserAndShelf({ name: 'ann', roles: [] }).subscribe();

    expect(couchService.post).toHaveBeenCalledWith('_users/_find', { selector: { _id: 'org.couchdb.user:ann' } });
    expect(couchService.get).not.toHaveBeenCalled();
  });

  it('keeps the password fields when you save your own profile', () => {
    const { couchService, service } = setup([ { ...publicDoc, ...credentials } ]);

    service.setUserAndShelf({ name: 'ann', roles: [] }).subscribe();
    service.updateUser({ ...publicDoc, firstName: 'Ann' }).subscribe();

    expect(couchService.put).toHaveBeenCalledWith('_users/org.couchdb.user:ann', expect.objectContaining(credentials));
  });

  it('never writes the logged-in user\'s credentials onto another member', () => {
    const { couchService, service } = setup([ { ...publicDoc, ...credentials } ]);
    service.setUserAndShelf({ name: 'ann', roles: [] }).subscribe();
    const archivedMember = { _id: 'org.couchdb.user:bob', _rev: '4-b', name: 'bob', roles: [], isArchived: true };
    couchService.post.mockReturnValue(of({ docs: [ archivedMember ] }));

    service.updateUser({ ...archivedMember, firstName: 'Bob' }).subscribe();

    expect(couchService.put).toHaveBeenCalledWith(
      '_users/org.couchdb.user:bob', { ...archivedMember, firstName: 'Bob', middleName: '', type: 'user' }
    );
  });

  it('signs in a server admin who has no user doc', () => {
    const { service } = setup([]);

    service.setUserAndShelf({ name: 'admin', roles: [ '_admin' ] }).subscribe();

    expect(service.get()).toEqual({ name: 'admin', roles: [ '_admin' ] });
  });

  it('logs an archived member out instead of signing them in', () => {
    const { pouchAuthService, service } = setup([ { ...publicDoc, isArchived: true } ]);
    const error = vi.fn();

    service.setUserAndShelf({ name: 'ann', roles: [] }).subscribe({ error });

    expect(pouchAuthService.logout).toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith({ isArchived: true });
    expect(service.get().name).toBe('');
  });
});

describe('UserService.addImageForReplication', () => {
  const replica = {
    _id: 'org.couchdb.user:ann@planet-a',
    _rev: '2-replica',
    userId: 'org.couchdb.user:ann',
    _attachments: { img: { digest: 'md5-old' } }
  };

  it('clears the replicated photo after the user removes theirs', () => {
    const couchService = {
      findAll: vi.fn().mockReturnValue(of([ replica ])),
      get: vi.fn().mockReturnValue(of({ _id: 'org.couchdb.user:ann', planetCode: 'planet-a', parentCode: 'parent' })),
      bulkDocs: vi.fn().mockReturnValue(of([]))
    };
    const service = new UserService(couchService as any, {} as any, {} as any);

    service.addImageForReplication(true, [ { _id: 'org.couchdb.user:ann', planetCode: 'planet-a', _attachments: {} } ]).subscribe();

    expect(couchService.bulkDocs).toHaveBeenCalledWith('attachments', [ {
      _id: replica._id,
      userId: 'org.couchdb.user:ann',
      planetCode: 'planet-a',
      parentCode: 'parent',
      _rev: replica._rev,
      _attachments: undefined
    } ]);
  });
});
