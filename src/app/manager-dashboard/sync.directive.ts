import { Directive, HostListener, Output, EventEmitter } from '@angular/core';
import { forkJoin, throwError, of } from 'rxjs';
import { switchMap, catchError, map, tap, throwIfEmpty } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import { SyncService } from '@shared/database/sync.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { deepEqual, planetAndParentId } from '@shared/utils';

import { ManagerService } from './manager.service';
import { ReportsService } from './reports/reports.service';

@Directive({ selector: '[planetSync]' })
export class SyncDirective {
  @Output() syncComplete = new EventEmitter<void>();

  planetConfiguration = this.stateService.configuration;

  constructor(
    private couchService: CouchService,
    private userService: UserService,
    private syncService: SyncService,
    private planetMessageService: PlanetMessageService,
    private managerService: ManagerService,
    private stateService: StateService,
    private reportsService: ReportsService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  @HostListener('click')
  runSyncClick() {
    this.dialogsLoadingService.start();
    this.updateReplicatorUsers().subscribe(() => {
      this.syncPlanet();
    }, error => {
      this.dialogsLoadingService.stop();
      this.planetMessageService.showMessage(error.error ? error.error.reason : error);
    });
  }

  syncPlanet() {
    forkJoin([ this.sendStatsToParent(), this.getParentUsers() ]).pipe(
      switchMap(([ res, users ]) => this.updateParentUsers(users)),
      switchMap(() => this.getAchievementsAndTeamAndNewsResources()),
      switchMap(([ achievements, teamResources, news ]: any[]) =>
        forkJoin(this.achievementResourceReplicator(achievements), this.teamAndNewsResourcesReplicator(teamResources, news))
      ),
      // A failed tags request completes without a value
      throwIfEmpty(() => $localize`Sync could not start, please try again`),
      tap({ error: () => this.dialogsLoadingService.stop() }),
      switchMap((replicators: any) => {
        this.dialogsLoadingService.stop();
        return this.syncService.openPasswordConfirmation().pipe(
          switchMap((credentials) => this.deleteOldReplicators().pipe(
            switchMap(() => this.syncService.runReplicators(this.replicatorList().concat(replicators.flat(2)), credentials))
          ))
        );
      }),
      switchMap(res => this.managerService.addAdminLog('sync'))
    ).subscribe(data => {
      this.planetMessageService.showMessage($localize`Syncing started`);
      this.syncComplete.emit();
    }, error => this.planetMessageService.showMessage(error.error ? error.error.reason : error));
  }

  // Runs after the password prompt, because a finished replication changes its _rev while the prompt is open
  deleteOldReplicators() {
    const defaultList = this.replicatorList((type) => (val) => this.syncService.replicatorId(val, type));
    return this.couchService.findAll('_replicator').pipe(
      switchMap((replicators: any[]) => this.syncService.deleteReplicators(
        replicators
          .filter(rep => rep._replication_state === 'completed' || defaultList.indexOf(rep._id) > -1)
          .map(rep => ({ ...rep, _deleted: true }))
      ))
    );
  }

  replicatorList(mapFunc = (type) => (val) => ({ continuous: this.planetConfiguration.alwaysOnline, ...val, type })) {
    const bothList = [
      { db: 'submissions', selector: { source: this.planetConfiguration.code } },
      { db: 'teams', selector: { $or: [ { teamType: 'sync' }, { docType: 'link' } ], teamPlanetCode: this.planetConfiguration.code } },
      { db: 'news', selector: { $or: [
        { messageType: 'sync', messagePlanetCode: this.planetConfiguration.code },
        { viewIn: { $elemMatch: { _id: planetAndParentId(this.planetConfiguration) } } }
      ] } },
      { db: 'team_activities', selector: { teamType: 'sync', teamPlanetCode: this.planetConfiguration.code } },
      { db: 'tasks', selector: { 'sync.type': 'sync', 'sync.planetCode': this.planetConfiguration.code } },
      { db: 'meetups', selector: { 'sync.type': 'sync', 'sync.planetCode': this.planetConfiguration.code } }
    ];
    const pushList = [ ...this.pushList(), ...bothList ];
    const pullList = [ ...this.pullList(), ...bothList ];
    const internalList = [
      { dbSource: '_users', db: 'tablet_users', selector: { isUserAdmin: false, requestId: { $exists: false } }, continuous: true },
      {
        dbSource: 'meetups',
        db: 'community_meetups',
        selector: { link: { teams: { $eq: planetAndParentId(this.planetConfiguration) } } },
        continuous: true
      }
    ];
    return pushList.map(mapFunc('push')).concat(pullList.map(mapFunc('pull'))).concat(internalList.map(mapFunc('internal')));
  }

  pushList() {
    return [
      { db: 'courses_progress' },
      { db: 'feedback' },
      { db: 'login_activities' },
      { db: 'ratings' },
      { db: 'resource_activities' },
      { dbSource: 'replicator_users', dbTarget: 'child_users' },
      { db: 'admin_activities' },
      { db: 'achievements', selector: { sendToNation: true, createdOn: this.planetConfiguration.code } },
      { db: 'apk_logs' },
      { db: 'myplanet_activities' },
      { db: 'notifications', selector: { userPlanetCode: this.planetConfiguration.parentCode } },
      { db: 'attachments', selector: { planetCode: this.planetConfiguration.code } },
      { db: 'course_activities' },
      { db: 'search_activities' },
      { db: 'health', selector: { planetCode: this.planetConfiguration.code } },
    ];
  }

  pullList() {
    return [
      { db: 'feedback', selector: { source: this.planetConfiguration.code } },
      { db: 'notifications', selector: { userPlanetCode: this.planetConfiguration.code } },
      { db: 'attachments', selector: { planetCode: this.planetConfiguration.parentCode } }
    ];
  }

  updateReplicatorUsers() {
    return forkJoin([
      this.couchService.findAll('_users', findDocuments({ isUserAdmin: { $exists: true }, requestId: { $exists: false } })),
      this.couchService.findAll('replicator_users')
    ]).pipe(
      switchMap(([ users, repUsers ]) => this.couchService.post(
        'replicator_users/_bulk_docs', { docs: this.changedDocs(this.createReplicatorUserDocs(users), repUsers) }
      ))
    );
  }

  changedDocs(newDocs: any[], savedDocs: any[]) {
    const deletedDocs = savedDocs
      .filter(saved => !newDocs.some(doc => doc._id === saved._id))
      .map(({ _id, _rev }) => ({ _id, _rev, _deleted: true }));
    const updatedDocs = newDocs.flatMap(doc => {
      const saved = savedDocs.find(({ _id }) => _id === doc._id);
      const newDoc = { ...doc, _rev: saved?._rev };
      return deepEqual(newDoc, saved) ? [] : [ newDoc ];
    });
    return [ ...deletedDocs, ...updatedDocs ];
  }

  createReplicatorUserDocs(users: any[]) {
    const planetCode = this.planetConfiguration.code;
    return users.map((user: any) => {
      // Attachment stubs can not be saved on another doc, and credentials stay on this planet
      const { _id, _rev, _attachments, ...userProps } = this.userService.getUserProperties(user);
      return {
        ...userProps,
        _id: user.name + '@' + planetCode,
        couchId: user._id,
        planetCode
      };
    });
  }

  sendStatsToParent() {
    const { code, parentDomain: domain } = this.planetConfiguration;
    return forkJoin([
      this.reportsService.getDatabaseCount('resources'),
      this.reportsService.getDatabaseCount('courses'),
      this.getChildStats(code, domain)
    ]).pipe(switchMap(([ totalResources, totalCourses, stats ]) => {
      const { error, reason, docs, rows, ...statsDoc } = stats;
      return this.couchService.post('child_statistics', { _id: code, ...statsDoc, totalCourses, totalResources }, { domain });
    }));
  }

  getChildStats(code, domain) {
    return this.couchService.get('child_statistics/' + code, { domain }).pipe(catchError((err) => {
      if (err.error.reason === 'missing') {
        return of({});
      }
      return throwError(err);
    }));
  }

  achievementResourceReplicator(achievements: any[]) {
    return this.syncService.replicatorsArrayWithTags(
      achievements.filter(a => a.sendToNation === true).map(a => ({ db: 'achievements', item: a })), 'push', 'local'
    ).pipe(map(replicators => replicators.filter(rep => rep.db !== 'achievements')));
  }

  getParentUsers() {
    return this.couchService.findAll(
      '_users',
      findDocuments({ planetCode: this.planetConfiguration.parentCode }),
      { domain: this.planetConfiguration.parentDomain }
    );
  }

  updateParentUsers(newUsers: any[]) {
    const userDocs = newUsers.map(newUser => {
      const { _attachments, ...user } = this.userService.getUserProperties(newUser);
      return user;
    });
    return this.couchService.findAll('parent_users').pipe(
      switchMap((savedUsers: any[]) => this.couchService.bulkDocs('parent_users', this.changedDocs(userDocs, savedUsers)))
    );
  }

  getAchievementsAndTeamAndNewsResources() {
    return forkJoin([
      this.couchService.findAll('achievements', findDocuments({ sendToNation: true, createdOn: this.planetConfiguration.code })),
      this.couchService.findAll(
        'teams', findDocuments({ docType: 'resourceLink', teamType: 'sync', teamPlanetCode: this.planetConfiguration.code })
      ),
      this.couchService.findAll('news', findDocuments({ images: { $exists: true }, messageType: 'sync' }))
    ]);
  }

  teamAndNewsResourcesReplicator(teamResources: any[], news: any[]) {
    const replicator = linkDoc => ({ db: 'resources', item: { _id: linkDoc.resourceId } });
    return forkJoin([
      this.syncService.replicatorsArrayWithTags(
        [
          ...teamResources.map(replicator),
          ...news.map(post => post.images.map(replicator)).flat()
        ],
        'push',
        'local'
      ),
      this.syncService.replicatorsArrayWithTags(
        news.filter(post => post.createdOn !== this.planetConfiguration.code).map(post => post.images.map(replicator)).flat(),
        'pull',
        'parent'
      )
    ]);
  }

}
