import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { switchMap, tap } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';

interface SessionInfo {
  userCtx: {
    name: string;
    roles: string[];
  };
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {

  constructor(private couchService: CouchService) {}

  getSessionInfo(): Observable<SessionInfo> {
    return this.couchService.get('_session');
  }

  login(name: string, password: string) {
    return this.couchService.post('_session', { name, password });
  }

  signup(name: string, password: string, { roles = [], metadata = {} }: { roles?: string[], metadata?: any } = {}) {
    return this.couchService.currentTime().pipe(
      switchMap((date) => this.couchService.put(`_users/org.couchdb.user:${name}`, {
        ...this.couchService.fillInDateFields(metadata, date), name, password, roles, type: 'user'
      }))
    );
  }

  logout() {
    return this.couchService.delete('_session').pipe(
      // Builds before #10355 copied the feedback database into this browser; logout has deleted that copy since
      tap(() => indexedDB.deleteDatabase('_pouch_local-feedback'))
    );
  }

}
