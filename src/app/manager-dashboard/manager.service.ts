import { Injectable } from '@angular/core';
import { of, forkJoin } from 'rxjs';
import { map, catchError } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { findDocuments } from '@shared/database/mango-queries';

import { ReportsService } from './reports/reports.service';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class ManagerService {

  private get configuration() {
    return this.stateService.configuration;
  }

  constructor(
    private couchService: CouchService,
    private userService: UserService,
    private stateService: StateService,
    private activityService: ReportsService
  ) {}

  addAdminLog(type) {
    const log = {
      createdOn: this.configuration.code,
      parentCode: this.configuration.parentCode,
      user: this.userService.get().name,
      time: this.couchService.datePlaceholder
    };
    return this.couchService.updateDocument('admin_activities', { ...log, type });
  }

  getLogs(tillDate: number) {
    const configuration = this.configuration;
    const adminName = configuration.adminName.split('@')[0];
    return forkJoin([
      this.activityService.getAdminActivities({ planetCode: configuration.code, tillDate }),
      this.activityService.getActivities('resource_activities', 'byPlanetRecent'),
      this.couchService.findAll('ratings', findDocuments(
        { createdOn: configuration.code, time: { $gt: tillDate }, 'user.name': { $ne: adminName } }, [ '_id' ]
      ))
    ]).pipe(map(([ adminActivities, resourceVisits, ratings ]) => ({
      resourceVisits: (resourceVisits.rows.find(row => row.key === configuration.code) || { value: 0 }).value,
      ratings: ratings.length,
      ...this.activityService.mostRecentAdminActivities(configuration, [], adminActivities)
    })));
  }

  getPushedList() {
    return this.couchService.findAll(
      'send_items',
      findDocuments({ sendTo: this.configuration.code }),
      { domain: this.configuration.parentDomain }
    );
  }

  createPin() {
    // Use window.crypto.getRandomValues for cryptographically secure random digits
    const pinArray = new Uint8Array(4);
    window.crypto.getRandomValues(pinArray);
    // Map random bytes to digits 0-9 without modulo bias
    return Array.from(pinArray, byte => {
      // Discard and retry if value is > 249 to prevent modulo bias
      let digit = byte;
      while (digit > 249) {
        digit = window.crypto.getRandomValues(new Uint8Array(1))[0];
      }
      return (digit % 10).toString();
    }).join('');
  }

  getChildPlanets(onlyAccepted = false, parentCode = this.stateService.configuration.code, domain?) {
    const selector = onlyAccepted ?
      { $or: [
        { parentCode, registrationRequest: 'accepted' },
        { docType: 'parentName' }
      ] } :
      { _id: { $gt: null } };
    return this.couchService.findAll('communityregistrationrequests',
      findDocuments(selector, 0, [ { createdDate: 'desc' } ] ), domain ? { domain } : undefined);
  }

  updateCredentialsYml({ name, password }) {
    if (environment.production === true) {
      const opts = {
        responseType: 'text',
        withCredentials: false,
        headers: { 'Content-Type': 'text/plain' }
      };
      return this.couchService.getUrl('updateyml?u=' + name + ',' + password, opts);
    }
    return of({});
  }

  getVersion(app: 'planet' | 'myPlanet', opts: any = {}) {
    return this.couchService.getUrl(`${app === 'myPlanet' ? 'apk' : ''}version`, opts).pipe(catchError(() => of('N/A')));
  }

  getApkLatestVersion(opts: any = {}) {
    return this.couchService.getUrl('versions', opts).pipe(
      map((response: any) => JSON.parse(response)),
      catchError(() => of({}))
    );
  }

}
