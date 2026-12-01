import { Component, Inject, LOCALE_ID, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { formatDate } from '@angular/common';
import { NonNullableFormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { switchMap, map } from 'rxjs/operators';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatButton } from '@angular/material/button';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';

import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { CsvService } from '@shared/export/csv.service';
import { filterSpecificFieldsHybrid } from '@shared/tables/table.helpers';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { appSourceLabel, appSourceOf } from '@shared/android/app-source';

import { ManagerService } from '../../manager.service';
import { ReportsService } from '../reports.service';
import { attachNamesToPlanets, getDomainParams, areNoChildren, endOfDay } from '../reports.utils';
import { MyPlanetFiltersBase } from './filter.base';
import { TimePipe } from '../time.pipe';
import { MyPlanetToolbarComponent } from './myplanet-toolbar.component';
import { MyPlanetTableComponent } from './myplanet-table.component';

@Component({
  templateUrl: './reports-myplanet.component.html',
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
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  providers: [ TimePipe ]
})
export class ReportsMyPlanetComponent extends MyPlanetFiltersBase implements OnInit {

  private allPlanets: any[] = [];
  planets: any[] = [];
  isMobile: boolean;
  planetType = this.stateService.configuration.planetType;
  configuration = this.stateService.configuration;
  hubId: string | null = null;
  hub = { spokes: [] };
  get childType() {
    return this.planetType === 'center' ? $localize`Community` : $localize`Nation`;
  }

  constructor(
    private csvService: CsvService,
    private couchService: CouchService,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService,
    private managerService: ManagerService,
    private reportsService: ReportsService,
    private route: ActivatedRoute,
    private timePipe: TimePipe,
    fb: NonNullableFormBuilder,
    activityService: ReportsService,
    @Inject(LOCALE_ID) private localeId: string
  ) {
    super(fb, activityService, 'all');
  }

  ngOnInit() {
    this.resetDateFilter();
    this.isLoading = true;
    this.getMyPlanetList(this.route.snapshot.params.hubId);
  }

  setAllPlanets(planets: any[], myPlanets: any[]) {
    this.allPlanets = planets.map(planet => ({
      ...planet,
      children: this.filterMyPlanetData(
        this.myPlanetGroups(planet, myPlanets).map((child: any) => ({
          count: child.count,
          totalUsedTime: child.sum,
          ...child.max,
          source: appSourceLabel({ app: child.appSource })
        }))
      )
    }));
  };

  filterMyPlanetData(data: any[]) {
    return data
      .filter(item => !this.selectedVersion || item.versionName === this.selectedVersion)
      .filter(item => {
        const itemDate = item.time || item.last_synced;
        return !itemDate || (itemDate >= this.startDate.getTime() && itemDate <= endOfDay(this.endDate).getTime());
      });
  }

  getUniqueVersions(myPlanets: any[]) {
    this.versions = Array.from(new Set(myPlanets.map(planet =>
      planet.versionName || (planet.usages && planet.usages.length > 0 ? planet.usages[0].versionName : null)
    ))).filter(version => version).sort();
  }

  getEarliestDate(myPlanets: any[]): Date {
    const earliest = Math.min(...myPlanets.flatMap(planet => {
      const dates = [];
      if (planet.time) {
        dates.push(Number(planet.time));
      }
      if (planet.last_synced) {
        dates.push(Number(planet.last_synced));
      }
      if (planet.usages) {
        dates.push(...planet.usages.map(usage => Number(usage.time || usage.last_synced)));
      }
      return dates;
    }));
    return new Date(earliest);
  }

  applyFilters() {
    this.planets = this.allPlanets
      .filter(planet => !this.searchValue || filterSpecificFieldsHybrid([ 'name' ], [ 'doc.code' ])(planet, this.searchValue))
      .map(planet => ({
        ...planet,
        children: this.filterMyPlanetData(planet.children)
      }));
    this.isEmpty = areNoChildren(this.planets);
  }

  myPlanetGroups(planet: any, myPlanets: any[]) {
    return this.reportsService.groupBy(
      myPlanets
        .filter(myPlanet => myPlanet.createdOn === planet.doc.code || myPlanet.parentCode === planet.doc.code)
        .flatMap(myPlanet => {
          const activities = myPlanet.type === 'usages' ? myPlanet.usages || [] : [ myPlanet ];
          return activities.map(activity => {
            const app = activity.app === undefined ? myPlanet.app : activity.app;
            return { ...activity, appSource: appSourceOf({ ...activity, app }) };
          });
        }),
      [ 'androidId', 'appSource' ],
      { maxField: 'time', sumField: 'totalUsed' }
    );
  }

  getMyPlanetList(hubId) {
    this.isLoading = true;
    this.myPlanetRequest(hubId).subscribe(
      ([ planets, myPlanets ]: [ any, any ]) => {
        this.updateMinDate(this.getEarliestDate(myPlanets));
        this.getUniqueVersions(myPlanets);
        this.setAllPlanets(
          [ { doc: this.configuration } ].concat(
            planets.filter(planet => planet.doc.docType !== 'parentName')
          ).map((planet: any) => ({ ...planet, name: planet.nameDoc ? planet.nameDoc.name : planet.doc.name })),
          myPlanets
        );
        this.planets = this.allPlanets;
        this.onTimeFilterChange(this.selectedTimeFilter);
        this.isEmpty = areNoChildren(this.planets);
        this.isLoading = false;
      },
      (error) => {
        this.planetMessageService.showAlert($localize`There was a problem getting myPlanet activity.`);
        this.isLoading = false;
      }
    );
  }

  myPlanetRequest(hubId) {
    const { planetCode, domain } = getDomainParams(this.configuration, hubId !== undefined);
    return (hubId ? this.couchService.findAll('hubs', findDocuments({ planetId: hubId }), { domain }) : of([])).pipe(
      switchMap((hubs: any) => {
        this.hub = hubs[0] || { spokes: [] };
        const selector = findDocuments({ createdOn: { $in: this.hub.spokes } });
        return forkJoin([
          this.managerService.getChildPlanets(true, planetCode, domain),
          this.couchService.findAll('myplanet_activities'),
          hubId ? this.couchService.findAll('myplanet_activities', selector, { domain }) : of([])
        ]);
      }),
      map(([ planets, myPlanets, hubMyPlanets ]) => {
        const filteredPlanets = attachNamesToPlanets(planets)
          .filter((planet: any) => planet.doc.docType !== 'parentName' && (!hubId || this.hub.spokes.indexOf(planet.doc.code) > -1));
        return [ filteredPlanets, myPlanets.concat(hubMyPlanets) ];
      })
    );
  }

  private mapToCsvData(children: any[], planetName?: string): any[] {
    return children.map((data: any) => ({
      ...(planetName ? { [$localize`Planet Name`]: planetName } : {}),
      [$localize`ID`]: (data.androidId || data.uniqueAndroidId || '').toString(),
      [$localize`Name`]: data.deviceName || data.customDeviceName,
      [$localize`Source`]: data.source,
      [$localize`Last Synced`]: data.time && data.time !== 0 ?
        formatDate(data.time, 'mediumDate', this.localeId) :
        data.last_synced && data.last_synced !== 0 ?
          formatDate(data.last_synced, 'mediumDate', this.localeId) :
          $localize`N/A`,
      [$localize`Version`]: data.versionName,
      [$localize`No of Visits`]: data.count,
      [$localize`Used Time`]: this.timePipe.transform(data.totalUsedTime),
    }));
  }

  exportAll(): void {
    this.csvService.exportMyPlanet(
      this.planets, undefined, (children, planetName) => this.mapToCsvData(children, planetName), $localize`myPlanet Reports`
    );
  }

  exportSingle(planet: any): void {
    this.csvService.exportMyPlanet(
      planet.children, planet.name, (children, planetName) => this.mapToCsvData(children, planetName),
      $localize`myPlanet Reports for ${planet.name}`
    );
  }

}
