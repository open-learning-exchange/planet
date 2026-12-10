import { of } from 'rxjs';
import { vi } from 'vitest';

import { ChangePasswordDirective } from './change-password.directive';

describe('ChangePasswordDirective', () => {
  it('reactivates an archived member when an admin resets their password', () => {
    const userService = { updateUser: vi.fn().mockReturnValue(of({ ok: true })) };
    const directive = new ChangePasswordDirective(
      userService as any, {} as any, {} as any, {} as any, {} as any, { configuration: {} } as any, {} as any, {} as any
    );

    directive.changePassword({ password: 'new-pass' }, {
      _id: 'org.couchdb.user:ann', name: 'ann', roles: [], key: 'health-key', isArchived: true, archiveReason: 'Moving away'
    }).subscribe();

    expect(userService.updateUser).toHaveBeenCalledWith({
      _id: 'org.couchdb.user:ann', name: 'ann', roles: [], key: 'health-key', password: 'new-pass'
    });
  });
});
