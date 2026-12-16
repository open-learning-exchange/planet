import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  it('signs up with the _users document CouchDB expects, dates filled in', async () => {
    const datePlaceholder = {};
    const couchService = {
      currentTime: vi.fn().mockReturnValue(of(1700000000000)),
      fillInDateFields: vi.fn((data, date) => ({ ...data, joinDate: date })),
      put: vi.fn().mockReturnValue(of({ ok: true, id: 'org.couchdb.user:ana' }))
    };
    const service = new AuthService(couchService as any);

    const opts = { roles: [ 'learner' ], metadata: { planetCode: 'here', joinDate: datePlaceholder } };
    await service.signup('ana', 'secret', opts).toPromise();

    expect(couchService.put).toHaveBeenCalledWith('_users/org.couchdb.user:ana', {
      planetCode: 'here', joinDate: 1700000000000, name: 'ana', password: 'secret', roles: [ 'learner' ], type: 'user'
    });
  });
});
