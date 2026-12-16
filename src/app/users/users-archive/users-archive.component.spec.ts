import { FormBuilder } from '@angular/forms';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { UsersArchiveComponent } from './users-archive.component';

describe('UsersArchiveComponent', () => {
  it('archives without the password fields, so CouchDB refuses the member, and keeps the health key', () => {
    const doc = {
      _id: 'org.couchdb.user:ann', _rev: '3-a', name: 'ann', roles: [ 'learner' ], leadershipTitle: 'Coordinator',
      derived_key: 'dk', iterations: 10, password_scheme: 'pbkdf2', salt: 'salt', key: 'health-key', iv: 'health-iv'
    };
    const couchService = { put: vi.fn().mockReturnValue(of({ ok: true })) };
    const userService = { get: () => ({ name: 'ann' }), findUserDoc: vi.fn().mockReturnValue(of(doc)), setUserLogout: vi.fn() };
    const component = new UsersArchiveComponent(couchService as any, new FormBuilder().nonNullable, userService as any);

    component.ngOnInit();
    component.archiveForm.setValue({ description: 'Moving away' });
    component.onSubmit();

    expect(userService.findUserDoc).toHaveBeenCalledWith('ann');
    expect(couchService.put).toHaveBeenCalledWith('_users/org.couchdb.user:ann', {
      _id: 'org.couchdb.user:ann', _rev: '3-a', name: 'ann', roles: [ 'learner' ], leadershipTitle: 'Coordinator',
      key: 'health-key', iv: 'health-iv', isArchived: true, archiveReason: 'Moving away'
    });
    expect(userService.setUserLogout).toHaveBeenCalled();
  });
});
