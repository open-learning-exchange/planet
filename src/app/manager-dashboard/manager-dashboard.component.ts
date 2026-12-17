import { Component, OnInit, isDevMode, OnDestroy } from '@angular/core';
import { map, switchMap, takeUntil, finalize, toArray } from 'rxjs/operators';
import { concat, forkJoin, Observable, of, Subject } from 'rxjs';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { MatCard, MatCardHeader, MatCardTitle, MatCardContent } from '@angular/material/card';

import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { filterSpecificFields, createDeleteArray } from '@shared/tables/table.helpers';
import { DialogsListComponent } from '@shared/dialogs/dialogs-list.component';
import { StateService } from '@shared/state.service';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { PlanetBetaDirective } from '@shared/auth/planet-beta.directive';

import { CoursesService } from '../courses/courses.service';
import { ConfigurationService } from '../configuration/configuration.service';
import { ManagerService } from './manager.service';

@Component({
  templateUrl: './manager-dashboard.component.html',
  styleUrls: ['./manager-dashboard.scss'],
  imports: [
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    AuthorizedRolesDirective,
    MatAnchor,
    MatButton,
    PlanetBetaDirective,
    MatCard,
    MatCardHeader,
    MatCardTitle,
    MatCardContent,
    DatePipe
  ]
})

export class ManagerDashboardComponent implements OnInit, OnDestroy {
  isUserAdmin = false;
  planetConfiguration = this.stateService.configuration;
  planetType = this.planetConfiguration.planetType;
  showResendConfiguration = false;
  requestStatus = 'loading';
  devMode = isDevMode();
  deleteCommunityDialog: any;
  versionLocal = '';
  versionParent = '';
  versionLatestApk = '';
  versionLocalApk = '';
  notAvailable = $localize`N/A`;
  dialogRef: MatDialogRef<DialogsListComponent>;
  resetPinDialog: MatDialogRef<DialogsPromptComponent>;
  pin: string;
  activityLogs: any = {};
  private onDestroy$ = new Subject<void>();
  fetchItemCount = 0;
  pendingPushCount = 0;
  isHub = false;
  streaming: boolean;
  overlayOpen = false;
  gridRowHeight = '2rem';

  constructor(
    private userService: UserService,
    private couchService: CouchService,
    private coursesService: CoursesService,
    private router: Router,
    private planetMessageService: PlanetMessageService,
    private dialogsListService: DialogsListService,
    private dialog: MatDialog,
    private configurationService: ConfigurationService,
    private stateService: StateService,
    private managerService: ManagerService,
    private dialogGuard: DialogGuardService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  ngOnInit() {
    this.streaming = this.planetConfiguration.streaming;
    this.isUserAdmin = this.userService.get().isUserAdmin;
    if (this.planetType !== 'center') {
      this.checkRequestStatus();
      this.setVersions();
      this.checkHub();
    }
    this.getSatellitePin();
    this.couchService.currentTime().pipe(switchMap((time: number) => {
      const tillDate = new Date(time);
      return this.managerService.getLogs(new Date(tillDate.getFullYear(), tillDate.getMonth(), tillDate.getDate() - 30).getTime());
    })).subscribe(logs => this.activityLogs = logs);
    this.countFetchItemAvailable();
    forkJoin([
      this.couchService.findAll('send_items'),
      this.managerService.getChildPlanets(true)
    ]).subscribe(([ items, child ]: [ any, any ]) => {
      this.pendingPushCount = items.reduce(
        (planets, item) => planets.concat(
          planets.indexOf(item.sendTo) > -1 || child.findIndex(p => p.code === item.sendTo) === -1 ? [] : [ item.sendTo ]
        ), []
      ).length;
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  getSatellitePin() {
    this.couchService.get('_node/nonode@nohost/_config/satellite/pin').subscribe((res) => this.pin = res);
  }

  resendConfig() {
    this.dialogsLoadingService.start();
    this.configurationService.patchConfiguration({ registrationRequest: 'pending' }).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(null,
      error => this.planetMessageService.showAlert($localize`An error occurred please try again.`),
      () => {
        this.planetMessageService.showMessage($localize`Registration request has been sent successfully.`);
        this.showResendConfiguration = false;
      }
    );
  }

  checkHub() {
    this.couchService.findAll('hubs',
      findDocuments({ planetId: this.planetConfiguration._id }, [ '_id' ], [], 1),
      { domain: this.planetConfiguration.parentDomain }
    ).subscribe(hub => this.isHub = hub.length > 0);
  }

  countFetchItemAvailable() {
    this.managerService.getPushedList().subscribe((pushedList: any) => {
      this.fetchItemCount = pushedList.length;
    });
  }

  checkRequestStatus() {
    this.couchService.post('communityregistrationrequests/_find',
      findDocuments(
        { code: this.planetConfiguration.code },
        [ 'registrationRequest' ]
      ),
      { domain: this.planetConfiguration.parentDomain }
    ).subscribe(data => {
      if (data.docs.length === 0) {
        this.showResendConfiguration = true;
        this.requestStatus = 'deleted';
      } else {
        this.requestStatus = data.docs[0].registrationRequest;
      }
    }, error => (error));
  }

  // Find on the user or shelf db (which have matching ids)
  findOnParent(db: string, user: any) {
    return this.couchService.post(`${db}/_find`,
      { selector: { _id: user._id }, fields: [ '_id', '_rev' ] },
      { domain: this.planetConfiguration.parentDomain });
  }

  deleteCommunity() {
    return {
      request: this.couchService.get('_users/org.couchdb.user:satellite').pipe(switchMap((res) =>
        forkJoin([
          this.couchService.delete('_users/org.couchdb.user:satellite?rev=' + res._rev),
          this.couchService.delete('_node/nonode@nohost/_config/satellite/pin')
        ])
      ),
      switchMap(() => this.couchService.findAll('_replicator')),
      switchMap((docs: any) => {
        const replicators = createDeleteArray(docs);
        const configuration = this.planetConfiguration;
        return forkJoin([
          this.couchService.delete('shelf/' + this.userService.get()._id + '?rev=' + this.userService.shelf._rev ),
          this.couchService.delete('configurations/' + configuration._id + '?rev=' + configuration._rev ),
          this.couchService.delete('_users/' + this.userService.get()._id + '?rev=' + this.userService.get()._rev ),
          this.couchService.delete('_node/nonode@nohost/_config/admins/' + this.userService.get().name, { withCredentials: true }),
          this.couchService.post('_replicator/_bulk_docs', { docs: replicators })
        ]);
      })),
      onNext: (res: any) => {
        this.deleteCommunityDialog.close();
        this.router.navigate([ '/login/configuration' ]);
      },
      onError: error => this.planetMessageService.showAlert($localize`An error occurred please try again.`)
    };
  }

  openDeleteCommunityDialog() {
    this.deleteCommunityDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: this.deleteCommunity(),
        changeType: 'delete',
        type: 'community',
        displayName: this.planetConfiguration.name
      }
    });
    // Reset the message when the dialog closes
    this.deleteCommunityDialog.afterClosed().subscribe();
  }

  setFilterPredicate(db: string) {
    switch (db) {
      case 'resources':
        return filterSpecificFields([ 'title' ]);
      case 'courses':
        return filterSpecificFields([ 'courseTitle' ]);
    }
  }

  sendOnAccept(db: string) {
    this.dialogGuard.open(`send-on-accept:${db}`, () =>
      this.dialogsListService.getListAndColumns(db).pipe(
        map(res => {
          const previousList = res.tableData.filter((doc: any) => doc.sendOnAccept === true);
          const initialSelection = previousList.map((doc: any) => doc._id);
          return this.dialog.open(DialogsListComponent, {
            data: {
              okClick: this.sendOnAcceptOkClick(db, previousList).bind(this),
              filterPredicate: this.setFilterPredicate(db),
              itemDescription: db,
              nameProperty: db === 'courses' ? 'courseTitle' : 'title',
              allowMulti: true,
              initialSelection,
              selectionOptional: true,
              ...res
            },
            maxHeight: '500px',
            width: '600px',
            autoFocus: false
          });
        })
      )
    ).pipe(takeUntil(this.onDestroy$)).subscribe(ref => this.dialogRef = ref);
  }

  sendOnAcceptOkClick(db: string, previousList: any[]) {
    return (selected: any[]) => {
      this.dialogsLoadingService.start();
      this.saveSendOnAccept(db, this.docIds(selected), this.docIds(previousList)).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe(() => {
        this.dialogRef.close();
        this.planetMessageService.showMessage($localize`Send on accept list updated`);
      }, () => this.planetMessageService.showAlert($localize`There was a problem updating the send on accept list`));
    };
  }

  // Loads the saved docs, because the copies of exams and resources inside a course can have an old _rev
  saveSendOnAccept(db: string, selectedIds: string[], previousIds: string[] = []): Observable<any> {
    const ids = [ ...selectedIds, ...previousIds ];
    if (ids.length === 0) {
      return of([]);
    }
    return this.couchService.findAll(db, findDocuments({ _id: { $in: ids } })).pipe(
      switchMap((savedDocs: any[]) => {
        const docs = savedDocs.map(doc => ({ ...doc, sendOnAccept: selectedIds.includes(doc._id) }));
        // A removed course saves last, so that its exams are still found on a retry if saving them fails
        return concat(
          ...this.saveSendOnAcceptAttachments(db, docs),
          this.couchService.post(db + '/_bulk_docs', { docs })
        ).pipe(toArray());
      })
    );
  }

  saveSendOnAcceptAttachments(db: string, docs: any[]): Observable<any>[] {
    const selected = docs.filter(doc => doc.sendOnAccept);
    switch (db) {
      case 'courses': {
        const { resources, exams } = this.coursesService.attachedItemsOfCourses(selected);
        const allExams = this.coursesService.attachedItemsOfCourses(docs).exams;
        // Not automatically removing attached resources because they can be selected independently
        return [
          this.saveSendOnAccept('resources', this.docIds(resources)),
          this.saveSendOnAccept('exams', this.docIds(exams), this.docIds(allExams))
        ];
      }
      case 'resources':
        return [ this.saveSendOnAccept('tags', selected.flatMap(resource => resource.tags || [])) ];
      default:
        return [];
    }
  }

  private docIds(docs: any[]): string[] {
    return docs.map(({ _id }) => _id);
  }

  confirmResetPin() {
    this.resetPinDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        type: 'pin',
        changeType: 'reset',
        okClick: {
          request: this.resetPin(),
          onNext: () => {
            this.resetPinDialog.close();
            this.getSatellitePin();
            this.planetMessageService.showMessage($localize`PIN reset successfully`);
          },
          onError: () => this.planetMessageService.showAlert($localize`There was an error resetting the PIN`)
        }
      }
    });
  }

  resetPin() {
    const userName = 'org.couchdb.user:satellite';
    return this.couchService.get('_users/' + userName).pipe(
      switchMap((data) => {
        const { derived_key, iterations, password_scheme, salt, ...satelliteProfile } = data;
        satelliteProfile.password = this.managerService.createPin();
        return forkJoin([
          this.couchService.put('_users/' + userName, satelliteProfile),
          this.couchService.put('_node/nonode@nohost/_config/satellite/pin', satelliteProfile.password)
        ]);
      })
    );
  }

  setVersions() {
    const opts = { responseType: 'text', withCredentials: false, headers: { 'Content-Type': 'text/plain' } };
    this.managerService.getVersion('planet', opts).subscribe((version: string) => this.versionLocal = version);
    this.managerService.getVersion('planet', { domain: this.planetConfiguration.parentDomain, ...opts })
      .subscribe((version: string) => this.versionParent = version);
    forkJoin([
      this.managerService.getVersion('myPlanet', opts),
      this.managerService.getApkLatestVersion(opts)
    ]).subscribe(( [ localVersion, latestVersion ]: [ string, any ]) => {
      this.versionLocalApk = localVersion.replace(/v/gi, '').trim();
      this.versionLatestApk = (latestVersion.latestapk || this.notAvailable).replace(/v/gi, '').trim();
    });
  }

}
