import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { forkJoin } from 'rxjs';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatIconButton } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';

import { CouchService } from '@shared/database/couchdb.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

import { ManagerService } from '../manager.service';
import { attachNamesToPlanets } from '../reports/reports.utils';
import { PendingTableComponent } from './pending-table.component';

@Component({
  templateUrl: './pending.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    MatToolbarRow,
    MatAccordion,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    PendingTableComponent
  ]
})
export class PendingComponent implements OnInit {

  data = [];
  planets = [];
  planetType = this.stateService.configuration.planetType;
  get childType() {
    return this.planetType === 'nation' ? $localize`Community` : $localize`Nation`;
  }
  displayedColumns = [ 'item' ];

  constructor(
    private couchService: CouchService,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService,
    private managerService: ManagerService
  ) {}

  ngOnInit() {
    this.getCommunityList();
  }

  filterData() {
    this.planets = this.planets.map((planet: any) => ({
      ...planet.doc,
      name: planet.nameDoc ? planet.nameDoc.name : planet.doc.name,
      children: this.data.filter((item: any) => item.sendTo === planet.doc.code)
    }));
  }

  getCommunityList() {
    forkJoin([
      this.couchService.findAll('send_items'),
      this.managerService.getChildPlanets()
    ]).subscribe(([ data, planets ]) => {
      this.planets = attachNamesToPlanets(planets).filter((planet: any) => planet.doc.docType !== 'parentName');
      this.data = data;
      this.filterData();
    }, (error) => this.planetMessageService.showAlert($localize`There was a problem getting ${this.childType}`));
  }

}
