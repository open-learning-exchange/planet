import { Component, Inject, LOCALE_ID, OnDestroy, OnInit } from '@angular/core';
import { formatDate } from '@angular/common';
import { NonNullableFormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { EMPTY, forkJoin, of, Subject } from 'rxjs';
import { catchError, map, switchMap, takeUntil } from 'rxjs/operators';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatButton } from '@angular/material/button';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';

import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { CsvService } from '@shared/export/csv.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { ManagerService } from '../../manager.service';
import { areNoChildren, endOfDay, getDomainParams } from '../reports.utils';
import { ReportsService } from '../reports.service';
import { MyPlanetFiltersBase } from './filter.base';
import { MyPlanetToolbarComponent } from './myplanet-toolbar.component';
import { MyPlanetTableComponent } from './myplanet-table.component';

@Component({
  templateUrl: './logs-myplanet.component.html',
  styleUrls: ['./myplanet.scss'],
  imports: [
    MyPlanetToolbarComponent,
    FormsModule,
    ReactiveFormsModule,
    MatToolbar,
    MatToolbarRow,
    MatButton,
    MatAccordion,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MyPlanetTableComponent,
    PlanetLoadingSpinnerComponent
  ]
})
export class LogsMyPlanetComponent extends MyPlanetFiltersBase implements OnInit, OnDestroy {

  private allPlanets: any[] = [];
  private datesChange$ = new Subject<void>();
  private onDestroy$ = new Subject<void>();
  apklogs: any[] = [];
  planetType = this.stateService.configuration.planetType;
  selectedChildren: any[] = [];
  types: string[] = [];
  selectedType = '';
  hubId: string | undefined = this.route.snapshot.params.hubId;
  get childType() {
    return this.planetType === 'center' ? $localize`Community` : $localize`Nation`;
  }

  constructor(
    private csvService: CsvService,
    private couchService: CouchService,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService,
    private managerService: ManagerService,
    private route: ActivatedRoute,
    fb: NonNullableFormBuilder,
    activityService: ReportsService,
    @Inject(LOCALE_ID) private localeId: string
  ) {
    super(fb, activityService, '24h');
  }

  ngOnInit() {
    this.datesChange$.pipe(
      switchMap(() => this.getApkLogs()),
      takeUntil(this.onDestroy$)
    ).subscribe(({ planets, apklogs }) => {
      this.getUniqueVersions(apklogs);
      this.getUniqueTypes(apklogs);
      this.setAllPlanets(planets, apklogs);
      this.applyFilters();
      this.isLoading = false;
    });
    this.getEarliestDate();
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  clearFilters() {
    this.selectedType = '';
    super.clearFilters();
  }

  setAllPlanets(planets: any[], apklogs: any[]) {
    this.allPlanets = planets.map(planet => ({
      ...planet,
      children: apklogs.filter(myPlanet => myPlanet.createdOn === planet.doc.code || myPlanet.parentCode === planet.doc.code)
    }));
  }

  filterLogs(logs: any[]) {
    return logs
      .filter(log => !this.selectedVersion || log.version === this.selectedVersion)
      .filter(log => !this.selectedType || log.type === this.selectedType);
  }

  getUniqueVersions(logs: any[]) {
    this.versions = Array.from(new Set([ this.selectedVersion, ...logs.map(log => log.version) ]))
      .filter(version => version).sort((a, b) => b.localeCompare(a));
  }

  getUniqueTypes(logs: any[]) {
    this.types = Array.from(new Set([ this.selectedType, ...logs.map(log => log.type) ])).filter(type => type).sort();
  }

  getEarliestDate() {
    this.isLoading = true;
    const { domain } = getDomainParams(this.stateService.configuration, !!this.hubId);
    const query = findDocuments({ time: { $gt: null } }, [ 'time' ], [ { time: 'asc' } ], 1);
    // Starting All Time at this planet's own earliest log would hide older ones from the hub's planets
    const unknownDate = of({ docs: [ { time: 0 } ] });
    forkJoin([
      this.couchService.findPage('apk_logs', query),
      this.hubId ? this.couchService.findPage('apk_logs', query, { domain }).pipe(catchError(() => unknownDate)) : of({ docs: [] })
    ]).pipe(takeUntil(this.onDestroy$)).subscribe(pages => {
      this.isLoading = false;
      this.updateMinDate(new Date(Math.min(Date.now(), ...pages.flatMap(({ docs }) => docs).map(({ time }) => Number(time)))));
      if (this.showCustomDateFields) {
        this.onDatesChange();
      }
    }, () => this.showLoadError());
  }

  getApkLogs() {
    const time = { $gte: `${this.startDate.getTime()}`, $lte: `${endOfDay(this.endDate).getTime()}` };
    return forkJoin([
      this.managerService.loadChildMyPlanetData('apk_logs', { time }, this.hubId),
      this.couchService.findAll('apk_logs', findDocuments({ time }))
    ]).pipe(
      map(([ { planets, docs }, ownLogs ]) => ({
        planets: [ { doc: this.stateService.configuration }, ...planets ]
          .map((planet: any) => ({ ...planet, name: planet.nameDoc ? planet.nameDoc.name : planet.doc.name })),
        apklogs: [ ...ownLogs, ...docs ] as any[]
      })),
      catchError(() => {
        this.showLoadError();
        return EMPTY;
      })
    );
  }

  showLoadError() {
    this.planetMessageService.showAlert($localize`There was a problem getting myPlanet activity.`);
    this.allPlanets = [];
    this.apklogs = [];
    this.isEmpty = false;
    this.isLoading = false;
  }

  protected onDatesChange() {
    this.isLoading = true;
    this.datesChange$.next();
  }

  onVersionChange(version: string) {
    this.selectedVersion = version;
    this.applyFilters();
  }

  onTypeChange(type: string) {
    this.selectedType = type;
    this.applyFilters();
  }

  applyFilters() {
    this.apklogs = this.allPlanets.map(planet => ({
      ...planet,
      children: this.filterLogs(this.searchDevices(planet))
    }));
    this.isEmpty = areNoChildren(this.apklogs);
  }

  private mapToCsvData = (children: any[], planetName?: string): any[] =>
    children.map((data: any) => ({
      ...(planetName ? { [$localize`Planet Name`]: planetName } : {}),
      [$localize`ID`]: data.androidId,
      [$localize`Name`]: data.deviceName || data.customDeviceName,
      [$localize`Type`]: data.type,
      [$localize`Time`]: data.time ? formatDate(Number(data.time), 'medium', this.localeId) : $localize`N/A`,
      [$localize`Version`]: data.version,
      [$localize`Error`]:  data.error || $localize`N/A`,
    }));

  exportAll(): void {
    this.csvService.exportMyPlanet(this.apklogs, undefined, this.mapToCsvData, $localize`myPlanet Logs`);
  }

  exportSingle(planet: any): void {
    this.csvService.exportMyPlanet(planet.children, planet.name, this.mapToCsvData, $localize`myPlanet Logs for ${planet.name}`);
  }

}
