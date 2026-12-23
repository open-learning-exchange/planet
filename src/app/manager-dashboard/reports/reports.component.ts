import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin, Subject } from 'rxjs';
import { takeUntil, switchMap } from 'rxjs/operators';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatIconButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { trackById } from '@shared/tables/table.helpers';

import { ReportsService } from './reports.service';
import { ManagerService } from '../manager.service';
import { arrangePlanetsIntoHubs, getDomainParams } from './reports.utils';
import { ReportsTableComponent } from './reports-table.component';

@Component({
  templateUrl: './reports.component.html',
  styles: [`
    mat-panel-title {
      align-items: center;
    }
  `],
  styleUrls: ['./reports.components.scss'],
  imports: [
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    MatToolbarRow,
    MatAnchor,
    MatAccordion,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    ReportsTableComponent
  ]
})
export class ReportsComponent implements OnInit, OnDestroy {

  onDestroy$ = new Subject<void>();
  hubs = [];
  sandboxPlanets = [];
  planets = [];
  hubId: string | null = null;
  configuration = this.stateService.configuration;
  trackById = trackById;

  constructor(
    private couchService: CouchService,
    private activityService: ReportsService,
    private planetMessageService: PlanetMessageService,
    private managerService: ManagerService,
    private stateService: StateService,
    private route: ActivatedRoute,
    private router: Router
  ) {}

  ngOnInit() {
    this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe(params => {
      this.hubId = params.get('hubId');
      this.getLogs();
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  findByPlanet({ rows }: { rows: any[] }, planetCode) {
    return (rows.find(row => row.key === planetCode) || { value: 0 }).value;
  }

  getLogs() {
    const { domain } = getDomainParams(this.configuration, this.hubId !== null);
    this.managerService.loadPlanets({ acceptedOnly: true, hubId: this.hubId }).pipe(
      switchMap(({ planets, hubs }) => {
        this.arrangePlanetData(planets, hubs);
        return forkJoin([
          this.activityService.getActivities('resource_activities', 'byPlanet', domain),
          this.activityService.getActivities('login_activities', 'byPlanet', domain),
          this.activityService.getAdminActivities({ domain })
        ]);
      })
    ).subscribe(([ resourceVisits, loginActivities, adminActivities ]) => {
      this.arrangePlanetData(this.planets.map(({ doc, nameDoc }) => ({
        nameDoc,
        doc: {
          ...doc,
          resourceViews: this.findByPlanet(resourceVisits, doc.code),
          userVisits: this.findByPlanet(loginActivities, doc.code),
          ...this.activityService.mostRecentAdminActivities(doc, [], adminActivities)
        }
      })), this.hubs);
    }, (error) => this.planetMessageService.showAlert($localize`There was a problem getting Activity Logs`));
  }

  arrangePlanetData(planets, hubData) {
    const { hubs, sandboxPlanets } = arrangePlanetsIntoHubs(planets, hubData);
    this.planets = planets;
    this.hubs = hubs;
    this.sandboxPlanets = sandboxPlanets;
  }

  viewReport(planet, event) {
    this.router.navigate([ 'detail', { parentCode: planet.parentCode, code: planet.code } ], { relativeTo: this.route });
    event.stopPropagation();
  }

}
