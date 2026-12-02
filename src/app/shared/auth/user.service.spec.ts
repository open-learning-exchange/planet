import { of } from 'rxjs';
import { vi } from 'vitest';

import { UserService } from './user.service';

describe('UserService.setUserAndShelf', () => {
  const credentials = { derived_key: 'dk', iterations: 10, password_scheme: 'pbkdf2', salt: 'salt' };
  // What the browser returns for a GET once it has cached the doc read before login
  const publicDoc = { _id: 'org.couchdb.user:ann', _rev: '1-a', name: 'ann', roles: [ 'learner' ] };

  const setup = (docs: any[]) => {
    const couchService = {
      post: vi.fn().mockReturnValue(of({ docs })),
      get: vi.fn().mockReturnValue(of(publicDoc)),
      put: vi.fn().mockReturnValue(of({ ok: true }))
    };
    const service = new UserService(couchService as any, { configuration: {} } as any);
    return { couchService, service };
  };

  it('keeps the password fields when you save your own profile', () => {
    const { couchService, service } = setup([ { ...publicDoc, ...credentials } ]);

    service.setUserAndShelf({ name: 'ann', roles: [] }).subscribe();
    service.updateUser({ ...publicDoc, firstName: 'Ann' }).subscribe();

    expect(couchService.put).toHaveBeenCalledWith('_users/org.couchdb.user:ann', expect.objectContaining(credentials));
  });

  it('signs in a server admin who has no user doc', () => {
    const { service } = setup([]);

    service.setUserAndShelf({ name: 'admin', roles: [ '_admin' ] }).subscribe();

    expect(service.get()).toEqual({ name: 'admin', roles: [ '_admin' ] });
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
    const service = new UserService(couchService as any, {} as any);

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
