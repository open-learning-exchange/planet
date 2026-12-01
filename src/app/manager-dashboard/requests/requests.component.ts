import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import { switchMap, takeUntil, finalize } from 'rxjs/operators';
import { forkJoin, of, Subject } from 'rxjs';
import { MatToolbar, MatToolbarRow } from '@angular/material/toolbar';
import { MatIconButton, MatButton, MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatTooltip } from '@angular/material/tooltip';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';

import { CouchService } from '@shared/database/couchdb.service';
import { filterSpecificFieldsHybrid } from '@shared/tables/table.helpers';
import { StateService } from '@shared/state.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { ListToolbarComponent, ActiveFilter } from '@shared/tables/list-toolbar.component';

import { ValidatorService } from '../../validators/validator.service';
import { CustomValidators } from '../../validators/custom-validators';
import { ReportsService } from '../reports/reports.service';
import { ManagerService } from '../manager.service';
import { attachNamesToPlanets, arrangePlanetsIntoHubs } from '../reports/reports.utils';
import { RequestsTableComponent } from './requests-table.component';

@Component({
  templateUrl: './requests.component.html',
  styleUrls: ['./requests.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ListToolbarComponent,
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    MatButtonToggleGroup,
    MatButtonToggle,
    MatFormField,
    MatLabel,
    MatSuffix,
    MatInput,
    MatTooltip,
    MatToolbarRow,
    MatButton,
    RequestsTableComponent,
    MatAccordion,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatAnchor
  ]
})
export class RequestsComponent implements OnInit, OnDestroy {

  searchValue = '';
  data = [];
  filteredData = [];
  hubs = [];
  sandboxPlanets = [];
  shownStatus = 'pending';
  onDestroy$ = new Subject<void>();
  planetType = this.stateService.configuration.planetType;
  activeFilters: ActiveFilter[] = [];
  get childType() {
    return this.planetType === 'nation' ? $localize`Network` : $localize`Region`;
  }

  constructor(
    private couchService: CouchService,
    private validatorService: ValidatorService,
    private dialogsFormService: DialogsFormService,
    private route: ActivatedRoute,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService,
    private reportsService: ReportsService,
    private managerService: ManagerService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  ngOnInit() {
    this.route.paramMap.pipe(
      takeUntil(this.onDestroy$)
    ).subscribe((params: ParamMap) => {
      const searchValue = params.get('search');
      this.searchValue = searchValue || '';
      this.getCommunityList();
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  shownStatusChange(newStatus: string) {
    this.shownStatus = newStatus;
    this.activeFilters = newStatus === 'accepted' ?
      [ { label: $localize`Connected`, clear: () => this.shownStatusChange('pending') } ] :
      [];
    this.filterData();
  }

  filterData(search = this.searchValue) {
    const planetFilterDoc = (planet) => ({ ...planet.doc, ...(planet.nameDoc ? { name: planet.nameDoc.name } : {}) });
    const filterFunction = filterSpecificFieldsHybrid([ 'name' ], [ 'code' ]);
    this.filteredData = this.data.filter(
      (planet) => planet.doc.registrationRequest === this.shownStatus && filterFunction(planetFilterDoc(planet), search)
    );
    const { hubs, sandboxPlanets } = arrangePlanetsIntoHubs(this.filteredData, this.hubs);
    this.hubs = hubs;
    this.sandboxPlanets = sandboxPlanets;
  }

  requestListFilter(filterValue: string) {
    this.searchValue = filterValue;
    this.filterData();
  }

  getCommunityList(search = this.searchValue) {
    forkJoin([
      this.managerService.getChildPlanets(),
      this.couchService.findAll('hubs')
    ]).subscribe(([ data, hubs ]) => {
      this.hubs = hubs;
      this.data = attachNamesToPlanets(data);
      this.filterData(search);
    }, (error) => this.planetMessageService.showAlert($localize`There was a problem getting ${this.childType}`));
  }

  addHubClick() {
    const type = this.childType;
    this.dialogsFormService.confirm(
      $localize`Add ${type}`,
      [
        { placeholder: $localize`Name`, name: 'name', required: true, type: 'textbox' },
        { type: 'selectbox', name: 'planetId', placeholder: $localize`Planet`, required: false,
          options: [
            { name: $localize`Select Planet`, value: '' },
            ...this.sandboxPlanets.map(p => ({ name: p.nameDoc ? p.nameDoc.name : p.doc.name, value: p.doc._id }))
          ]
        }
      ],
      {
        name: [ '', CustomValidators.required, ac => this.validatorService.isUnique$('hubs', 'name', ac) ],
        planetId: ''
      }
    ).pipe(switchMap((response: any) => response !== undefined ? this.couchService.post('hubs', { ...response, spokes: [] }) : of())
    ).subscribe(
      () => {
        this.planetMessageService.showMessage($localize`${type} Added`);
        this.getCommunityList();
      },
      () => this.planetMessageService.showAlert($localize`There was an error adding ${type}`)
    );
  }

  deleteHub(hub, event) {
    this.dialogsLoadingService.start();
    this.couchService.delete('hubs/' + hub._id + '?rev=' + hub._rev).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(
      () => this.getCommunityList(),
      () => this.planetMessageService.showAlert($localize`There was a problem deleting this network`)
    );
    event.stopPropagation();
  }

  view(planetId) {
    const hubPlanet = this.data.find(planet => planet.doc._id === planetId);
    this.reportsService.viewPlanetDetails(hubPlanet.doc);
  }
}
