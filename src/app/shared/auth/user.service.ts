import { Injectable } from '@angular/core';
import { switchMap, map, tap } from 'rxjs/operators';
import { of, Observable, Subject, BehaviorSubject, forkJoin, throwError } from 'rxjs';

import { CouchService } from '@shared/database/couchdb.service';
import { PouchAuthService } from '@shared/database/pouch-auth.service';
import { findDocuments } from '@shared/database/mango-queries';
import { addToArray, removeFromArray, dedupeShelfReduce } from '@shared/utils';
import { StateService } from '@shared/state.service';
import { parseGender } from '@shared/demographics/gender.constants';

import { environment } from '../../../environments/environment';

// Holds the currently logged in user information
// If available full profile from _users db, if not object in userCtx property of response from a GET _session
// userCtx object = { 'name': <user name>, 'roles': [ <user roles...> ] }

// Also handles writing log information for user sessions

@Injectable({
  providedIn: 'root'
})
export class UserService {
  private user: any = { name: '', roles: [] };
  private usersDb = '_users';
  private logsDb = 'login_activities';
  #shelf: any = { };
  skipNextShelfRefresh = false;

  get shelf(): any {
    return this.#shelf;
  }
  set shelf(shelf: any) {
    this.#shelf = shelf;
    if (Object.keys(shelf).length > 0 && !this.skipNextShelfRefresh) {
      this.shelfChange.next(shelf);
    }
    this.skipNextShelfRefresh = false;
  }
  currentSession: any;
  credentialProperties = [ 'derived_key', 'iterations', 'password_scheme', 'salt', 'key', 'iv' ];
  credentials: any;
  emptyShelf = { meetupIds: [], resourceIds: [], courseIds: [], myTeamIds: [] };

  // Create an observable for components that need to react to user changes can subscribe to
  private userChange = new Subject<any>();
  userChange$ = this.userChange.asObservable();
  private shelfChange = new BehaviorSubject<any>(this.emptyShelf);
  shelfChange$ = this.shelfChange.asObservable();
  private userLogout = new Subject<void>();
  userLogout$ = this.userLogout.asObservable();
  private notificationStateChange = new Subject<void>();
  notificationStateChange$ = this.notificationStateChange.asObservable();
  profileComplete = new BehaviorSubject<boolean>(false);
  profileComplete$ = this.profileComplete.asObservable();
  profileBanner = new BehaviorSubject<boolean>(true);
  profileBanner$ = this.profileBanner.asObservable();
  minBirthDate = new Date(1900, 0, 1);


  constructor(
    private couchService: CouchService,
    private stateService: StateService,
    private pouchAuthService: PouchAuthService
  ) {}

  set(user: any): any {
    this.user = user;
    this.userChange.next(user);
  }

  setNotificationStateChange() {
    this.notificationStateChange.next();
  }

  setUserLogout() {
    this.userLogout.next();
  }

  get(): any {
    return this.user;
  }

  // Not a GET: the browser can answer it with a copy cached from an anonymous or another member's read,
  // which has only the public fields, and saving that copy back drops the rest
  findUserDoc(name: string): Observable<any> {
    return this.couchService.post(`${this.usersDb}/_find`, { selector: { _id: `org.couchdb.user:${name}` } })
      .pipe(map(({ docs }) => docs[0]));
  }

  setUserAndShelf(user: any) {
    return this.findUserDoc(user.name)
      .pipe(switchMap((userData) => {
        if (userData?.isArchived) {
          return this.pouchAuthService.logout().pipe(switchMap(() => throwError(() => ({ isArchived: true }))));
        }
        if (userData) {
          this.credentials = this.getCredentials(userData);
          this.user = this.getUserProperties(userData);
          this.user.roles = [ ...this.user.roles, ...user.roles ].reduce(dedupeShelfReduce, []);
          this.userChange.next(this.user);
        } else {
          this.user = user;
        }
        // Get configuration information next if not in testing environment
        if (!environment.test) {
          return this.couchService.findAll('shelf', { selector: { _id: this.user._id } });
        }
        return of([ [] ]);
      }),
      switchMap(([ shelf ]: any[]) => {
        // Combine with empty shelf in case all fields are not present
        this.shelf = { ...this.emptyShelf, ...(shelf || {}) };
        return of(true);
      }));
  }

  // The user doc without hashed password and health key information
  getUserProperties(user): any {
    return Object.fromEntries(Object.entries(user).filter(([ key ]) => !this.credentialProperties.includes(key)));
  }

  private getCredentials(user): any {
    return this.credentialProperties.reduce((object, key) => ({ ...object, [key]: user[key] }), {});
  }

  getCurrentSession() {
    return this.currentSession ? of(this.currentSession) :
      this.couchService.post(
        this.logsDb + '/_find',
        findDocuments({ user: this.get().name }, [ '_id', '_rev', 'loginTime' ], [ { loginTime: 'desc' } ], 1)
      ).pipe(map(data => {
        this.currentSession = data.docs[0];
        return this.currentSession;
      }));
  }

  unset(): any {
    this.user = { name: '' };
    this.shelf = {};
    this.credentials = {};
    this.currentSession = undefined;
    this.userChange.next(this.user);
  }

  logObj(loginTime, logoutTime: any = 0) {
    return Object.assign({
      user: this.user.name,
      type: 'login',
      app: 'planet',
      loginTime,
      logoutTime,
      createdOn: this.stateService.configuration.code,
      parentCode: this.stateService.configuration.parentCode
    }, this.currentSession ? {
      _rev: this.currentSession._rev,
      _id: this.currentSession._id
    } : {});
  }

  // Safeguard to make sure user profile has been set by AuthGuard
  // before running newSessionLog()
  getNewLogObj() {
    return new Observable(observer => {
      const timer = setInterval(() => {
        if (this.user.name) {
          observer.next(this.logObj(this.couchService.datePlaceholder));
          observer.complete();
        }
      }, 500);
      return () => {
        clearInterval(timer);
      };
    });
  }

  newSessionLog() {
    return this.getNewLogObj().pipe(switchMap(logObj => this.couchService.updateDocument(this.logsDb, logObj)),
      map((res: any) => {
        this.currentSession = res.doc;
      }));
  }

  endSessionLog() {
    return this.getCurrentSession().pipe(
      switchMap(() => (
        this.couchService.updateDocument(this.logsDb, this.logObj(this.currentSession.loginTime, this.couchService.datePlaceholder))
      )),
      map((res: any) => {
        this.currentSession = res.doc;
        return res;
      })
    );
  }

  changeShelf(ids: string[], shelfName: string, type: string) {
    const currentIds = this.shelf[shelfName];
    const newIds: string[] = type === 'remove' ? removeFromArray(currentIds, ids) : addToArray(currentIds, ids);
    return this.updateShelf(newIds, shelfName);
  }

  updateShelf(ids: string[], shelfName: string) {
    const countChanged = Math.abs(this.shelf[shelfName].length - ids.length);
    const newShelf = { ...this.shelf, [shelfName]: ids };
    return this.couchService.put('shelf/' + this.user._id, newShelf).pipe(map((res) => {
      this.shelf = { ...newShelf, _rev: res.rev };
      return { shelf: this.shelf, countChanged };
    }));
  }

  countInShelf(ids: string[], shelfName: string) {
    return ids.reduce((counts: any, id) => {
      const added = this.shelf[shelfName].indexOf(id) > -1 ? 1 : 0;
      return ({
        ...counts,
        inShelf: counts.inShelf + added,
        notInShelf: counts.notInShelf + Math.abs(added - 1)
      });
    }, { inShelf: 0, notInShelf: 0 });
  }

  updateUser(userInfo) {
    const planetConfiguration = this.stateService.configuration;
    return this.findUserDoc(userInfo.name).pipe(switchMap((savedDoc) => {
      // Credentials come from the saved doc: the caller's copy may lack them, and the logged-in user's must never land on another member
      const newUserInfo = {
        ...userInfo,
        ...this.getCredentials(savedDoc),
        // Fix for Health & Achievements forms which can initialize middle name to undefined
        middleName: userInfo.middleName || '',
        roles: userInfo.roles.filter(role => role.indexOf('_') === -1)
      };
      return this.couchService.put(this.usersDb + '/org.couchdb.user:' + userInfo.name, { ...newUserInfo, type: 'user' }).pipe(
        switchMap(() => userInfo._id === this.user._id ? this.resetUserData(userInfo.name) : of({})),
        switchMap(() => {
          const profile = this.getUserProperties(newUserInfo);
          if (newUserInfo.name !== this.get().name) {
            this.userChange.next(profile);
          }
          if (planetConfiguration.adminName === newUserInfo.name + '@' + planetConfiguration.code) {
            return this.updateConfigurationContact(newUserInfo, planetConfiguration);
          }
          return of({ ok: true });
        })
      );
    }));
  }

  resetUserData(name: string) {
    return this.findUserDoc(name).pipe(tap(newUser => {
      const profile = this.getUserProperties(newUser);
      if (this.user.roles.indexOf('_admin') !== -1) {
        profile.roles.push('_admin');
      }
      this.credentials = this.getCredentials(newUser);
      this.set(profile);
    }));
  }

  updateConfigurationContact(userInfo, planetConfiguration) {
    const { firstName, lastName, middleName, email, phoneNumber } = userInfo;
    const configurationUrl = 'configurations/' + planetConfiguration._id;
    return this.couchService.get(configurationUrl).pipe(
      switchMap((configuration) => this.couchService.put(
        configurationUrl,
        { ...configuration, firstName, lastName, middleName, email, phoneNumber }
      )),
      map((res) => {
        this.stateService.requestData('configurations', 'local');
        return res;
      })
    );
  }

  doesUserHaveRole(searchRoles: string[]) {
    return this.user?.roles?.findIndex(userRole => searchRoles.findIndex(searchRole => searchRole === userRole) > -1) > -1;
  }

  isBetaEnabled(): boolean {
    const configuration = this.stateService.configuration;
    return configuration.betaEnabled === 'on' ||
      configuration.betaEnabled === 'user' && this.user.betaEnabled === true;
  }

  addImageForReplication(addNew = false, users: any[] = [ this.user ]) {
    const query = findDocuments({ _id: { $in: users.map(user => `${user._id}@${user.planetCode}`) } });
    return this.couchService.findAll('attachments', query).pipe(
      switchMap((attachmentDocs: any[]) => {
        const obs = users.reduce((obsArr, user) => {
          const attachment = user._attachments?.img;
          const attachmentDoc = attachmentDocs.find(aDoc => aDoc.userId === user._id);
          const replicatedDigest = attachmentDoc?._attachments?.img?.digest;
          if ((attachment || replicatedDigest) && ((attachmentDoc === undefined && addNew) || attachment?.digest !== replicatedDigest)) {
            return [ ...obsArr, this.getProfileImage(user, attachmentDoc) ];
          }
          return obsArr;
        }, []);
        return obs.length > 0 ? forkJoin(obs) : of(obs);
      }),
      switchMap((res: any[]) => res.length > 0 ? this.updateProfileImagesForReplication(res) : of([]))
    );
  }

  private getProfileImage(user, attachmentDoc = {}) {
    return this.couchService.get(`${this.usersDb}/${user._id}?attachments=true`, { headers: { Accept: 'application/json' } }).pipe(
      map(u => ({ ...u, attachmentDoc }))
    );
  }

  private updateProfileImagesForReplication(userDocs: any[]) {
    return this.couchService.bulkDocs('attachments', userDocs.map(userDoc => ({
      _id: `${userDoc._id}@${userDoc.planetCode}`,
      userId: userDoc._id,
      planetCode: userDoc.planetCode,
      parentCode: userDoc.parentCode,
      _rev: userDoc.attachmentDoc._rev,
      _attachments: userDoc._attachments
    })));
  }

  isProfileComplete() {
    const isComplete = !!(this.user.firstName && this.user.lastName && this.user.email && this.user.birthDate &&
      parseGender(this.user.gender) && this.user.language && this.user.phoneNumber && this.user.level);
    this.profileComplete.next(isComplete);
  }

}
