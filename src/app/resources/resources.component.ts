import { Component, OnInit, ViewChild, AfterViewInit, OnDestroy, ViewEncapsulation, HostBinding, Input } from '@angular/core';
import {
  MatDialog, MatDialogRef
} from '@angular/material/dialog';
import { MatPaginator, PageEvent } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { SelectionModel } from '@angular/cdk/collections';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntil, map, switchMap, startWith, skip, finalize, catchError, distinctUntilChanged, filter } from 'rxjs/operators';
import { Subject, of, combineLatest, defer } from 'rxjs';
import { FormControl } from '@angular/forms';
import { MatToolbarRow } from '@angular/material/toolbar';
import { NgTemplateOutlet, NgClass, DatePipe } from '@angular/common';
import { MatIconButton, MatButton, MatMiniFabButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { ReactiveFormsModule } from '@angular/forms';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/core';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatChipSet, MatChip } from '@angular/material/chips';

import { CouchService } from '@shared/database/couchdb.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import {
  filterSpecificFields, composeFilterFunctions, filterTags, filterAdvancedSearch, filterShelf,
  createDeleteArray, commonSortingDataAccessor, filterSpecificFieldsHybrid, trackById
} from '@shared/tables/table.helpers';
import { PaginatedSelection } from '@shared/tables/paginated-selection.helpers';
import { SyncService } from '@shared/database/sync.service';
import { PlanetTagInputComponent } from '@shared/forms/tags/planet-tag-input.component';
import { TagsService, rerouteCollections, routeCollections } from '@shared/forms/tags/tags.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogsListComponent } from '@shared/dialogs/dialogs-list.component';
import { couchAttachmentPath, findByIdInArray } from '@shared/utils';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { SearchService } from '@shared/search/search.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { PlanetFilteredAmountComponent } from '@shared/tables/planet-filtered-amount.component';
import { ListToolbarComponent, ActiveFilter, searchSelectionFilters } from '@shared/tables/list-toolbar.component';
import { ListActionsComponent } from '@shared/tables/list-actions.component';
import { PlanetTagSelectedInputComponent } from '@shared/forms/tags/planet-tag-selected-input.component';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { PlanetMarkdownPreviewComponent } from '@shared/markdown/planet-markdown-preview.component';
import { PlanetLocalStatusComponent } from '@shared/database/planet-local-status.component';
import { PlanetRatingDialogDirective } from '@shared/ratings/planet-rating-dialog.component';
import { PlanetRatingComponent } from '@shared/ratings/planet-rating.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { SearchFieldComponent } from '@shared/search/search-field.component';

import { ResourcesService } from './resources.service';
import { environment } from '../../environments/environment';
import {
  formatResourceAttachmentSize, hasResourceFile, resourceAttachmentFilename, resourceCoverUrl, resourceDownloadFilename, resourceFileType,
  resourceFileTypeValue
} from './resources.utils';
import { ResourcesSearchComponent, resourcesSearchCategories } from './search-resources/resources-search.component';
import { levelList } from './resources.constants';
import { FeedbackDirective } from '../feedback/feedback.directive';
import { ResourcesIconComponent } from './resources-icon.component';
import { CoursesService } from '../courses/courses.service';
import { TeamsService } from '../teams/teams.service';

@Component({
  selector: 'planet-resources',
  templateUrl: './resources.component.html',
  styleUrls: ['./resources.scss'],
  encapsulation: ViewEncapsulation.None,
  imports: [
    MatOption,
    MatSelect,
    ListToolbarComponent,
    ListActionsComponent,
    MatToolbarRow,
    NgTemplateOutlet,
    MatIconButton,
    MatIcon,
    ResourcesSearchComponent,
    MatFormField,
    PlanetTagInputComponent,
    ReactiveFormsModule,
    MatButton,
    MatLabel,
    MatMiniFabButton,
    RouterLink,
    PlanetFilteredAmountComponent,
    PlanetTagSelectedInputComponent,
    MatMenuTrigger,
    MatMenu,
    AuthorizedRolesDirective,
    NgClass,
    MatMenuItem,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatCheckbox,
    MatCellDef,
    MatCell,
    MatSortHeader,
    MatTooltip,
    MatChipSet,
    MatChip,
    PlanetMarkdownPreviewComponent,
    PlanetLocalStatusComponent,
    FeedbackDirective,
    PlanetRatingDialogDirective,
    PlanetRatingComponent,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatNoDataRow,
    MatPaginator,
    DatePipe,
    TruncateTextPipe,
    ResourcesIconComponent,
    SearchFieldComponent
  ]
})
export class ResourcesComponent implements OnInit, AfterViewInit, OnDestroy {
  isLoading = true;
  loadFailed = false;
  resources = new MatTableDataSource();
  pageEvent: PageEvent;
  @ViewChild(MatPaginator) paginator: MatPaginator;
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(ResourcesSearchComponent) searchComponent: ResourcesSearchComponent;
  @HostBinding('class') readonly hostClass = 'resources-list';
  @Input() isDialog = false;
  @Input() excludeIds = [];
  dialogRef: MatDialogRef<DialogsListComponent> | null = null;
  readonly dbName = 'resources';
  message = '';
  deleteDialog: any;
  selection = new SelectionModel(true, []);
  pageSelection = new PaginatedSelection(this.selection);
  onDestroy$ = new Subject<void>();
  parent = this.route.snapshot.data.parent;
  planetConfiguration = this.stateService.configuration;
  planetType = this.planetConfiguration.planetType;
  displayedColumns = [ 'title', 'createdDate' ];
  getOpts = this.parent ? { domain: this.planetConfiguration.parentDomain } : {};
  currentUser = this.userService.get();
  tagFilter = new FormControl([]);
  tags: any[] = [];
  // As of v0.1.13 ResourcesComponent does not have download link available on parent view
  urlPrefix = environment.couchAddress + '/' + this.dbName + '/';
  #titleSearch = '';
  get titleSearch(): string {
    return this.#titleSearch.trim();
  }
  set titleSearch(value: string) {
    // When setting the titleSearch, also set the resource filter
    this.resources.filter = value ? value : this.dropdownsFill();
    this.#titleSearch = value;
    this.recordSearch();
  }
  myView = this.route.snapshot.data.view;
  selectedNotAdded = 0;
  selectedAdded = 0;
  selectedSync = [];
  isAuthorized = false;
  showFilters = false;
  searchSelection: any = { isEmpty: true };
  filterPredicate = composeFilterFunctions(
    [
      filterAdvancedSearch(this.searchSelection, { fileType: resourceFileTypeValue }),
      filterTags(this.tagFilter),
      filterSpecificFieldsHybrid([ 'doc.title' ]),
      filterShelf({ value: this.myView === 'myLibrary' ? 'on' : 'off' }, 'libraryInfo')
    ]
  );
  trackById = trackById;
  initialSort = '';
  readonly isTabletOrSmaller = this.deviceInfoService.isTabletOrSmaller;
  get showInlineFilters() {
    return this.showFilters && !this.isTabletOrSmaller();
  }
  activeFilters: ActiveFilter[] = [];
  expandedElement: any = null;

  constructor(
    private couchService: CouchService,
    private dialog: MatDialog,
    private router: Router,
    private route: ActivatedRoute,
    private planetMessageService: PlanetMessageService,
    private userService: UserService,
    private resourcesService: ResourcesService,
    private syncService: SyncService,
    private dialogsListService: DialogsListService,
    private stateService: StateService,
    private dialogsLoadingService: DialogsLoadingService,
    public dialogGuard: DialogGuardService,
    private searchService: SearchService,
    private deviceInfoService: DeviceInfoService,
    private coursesService: CoursesService,
    private tagsService: TagsService,
    private teamsService: TeamsService
  ) {}

  ngOnInit() {
    if (this.myView !== 'myPersonals') {
      this.displayedColumns = [ 'select', 'title', 'info', 'createdDate', 'rating' ];
    }
    if (!this.isDialog) {
      this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe(params => this.tagFilter.setValue(routeCollections(params)));
    }
    this.titleSearch = '';
    this.dialogsLoadingService.start();
    combineLatest(this.resourcesService.resourcesListener(this.parent), this.userService.shelfChange$).pipe(
      startWith([ [], null ]), skip(1), takeUntil(this.onDestroy$),
      map(([ resources, shelf ]) => this.setupList(resources, (shelf || this.userService.shelf).resourceIds)),
      switchMap((resources) => this.parent ? this.couchService.localComparison(this.dbName, resources) : of(resources))
    ).subscribe((resources) => {
      this.resources.data = resources.filter(
        (resource: any) =>
          this.excludeIds.indexOf(resource._id) === -1 &&
          (this.myView === 'myPersonals' ?
            (resource.doc.private === true && (resource.doc.privateFor || {}).users === this.userService.get()._id) :
            resource.doc.private !== true)
      );
      this.resources.paginator = this.paginator;
      this.stopLoading();
    }, () => this.stopLoading());
    this.stateService.couchStateListener(this.dbName).pipe(
      filter(({ planetField }) => planetField === (this.parent ? 'parent' : 'local')),
      takeUntil(this.onDestroy$)
    ).subscribe(({ failed }) => {
      if (failed === true && !this.loadFailed) {
        this.planetMessageService.showAlert($localize`There was a problem getting resources.`);
      }
      this.loadFailed = failed === true;
    });
    this.resourcesService.requestResourcesUpdate(this.parent);
    this.resources.filterPredicate = this.filterPredicate;
    this.resources.sortingDataAccessor = commonSortingDataAccessor;
    // The desktop tag input echoes each value back, so every change would otherwise arrive twice
    this.tagFilter.valueChanges.pipe(distinctUntilChanged((previous, current) => previous.join() === current.join())).subscribe((tags) => {
      this.setActiveFilters();
      this.titleSearch = this.titleSearch;
      if (!this.isDialog) {
        rerouteCollections(this.router, tags);
      }
    });
    this.getTags();
    this.selection.changed.subscribe(({ source }) => this.onSelectionChange(source.selected));
    this.pageSelection.connect(this.resources, this.onDestroy$, { keepFilteredOut: this.isDialog });
    this.couchService.checkAuthorization('resources').subscribe((isAuthorized) => this.isAuthorized = isAuthorized);
    this.initialSort = this.route.snapshot.paramMap.get('sort');
  }

  setupList(resourcesRes, myLibrarys) {
    return resourcesRes.map((resource: any) => {
      const myLibraryIndex = myLibrarys.findIndex(resourceId => resource._id === resourceId);
      resource.canManage = this.currentUser.isUserAdmin ||
        (resource.doc.addedBy === this.currentUser.name && resource.doc.sourcePlanet === this.planetConfiguration.code);
      const downloadFilename = resourceAttachmentFilename(resource.doc);
      return {
        ...resource,
        libraryInfo: myLibraryIndex > -1,
        downloadUrl: downloadFilename ? this.urlPrefix + couchAttachmentPath(resource._id, downloadFilename) : '',
        downloadName: resourceDownloadFilename(resource.doc.title, downloadFilename),
        downloadFileSize: formatResourceAttachmentSize(resource.doc, downloadFilename),
        fileTypeLabel: resourceFileType(resource.doc)?.label,
        coverUrl: resourceCoverUrl(resource.doc, this.parent ? this.planetConfiguration.parentDomain : undefined)
      };
    });
  }

  // The listener emits on every update, so only the first emission ends the start() in ngOnInit
  private stopLoading() {
    if (this.isLoading) {
      this.isLoading = false;
      this.dialogsLoadingService.stop();
    }
  }

  ngAfterViewInit() {
    this.resources.sort = this.sort;
    this.resources.paginator = this.paginator;
  }

  getTags() {
    this.tagsService.getTags(this.dbName, this.parent).subscribe(tags => this.setTags(tags));
  }

  // Also takes the tag inputs' lists, which reload when a collection is created, renamed or deleted in their dialogs
  setTags(tags: any[]) {
    this.tags = tags;
    const knownTags = this.tagFilter.value.filter(tagId => tags.some(tag => tag._id === tagId));
    if (knownTags.length < this.tagFilter.value.length) {
      this.tagFilter.setValue(knownTags);
    } else {
      this.setActiveFilters();
    }
  }

  ngOnDestroy() {
    this.stopLoading();
    this.onDestroy$.next();
    this.onDestroy$.complete();
    this.recordSearch(true);
  }

  applyResFilter(filterResValue: string) {
    this.resources.filter = filterResValue;
  }

  updateResource(resource) {
    const { _id: resourceId } = resource;
    this.router.navigate([ '/resources/update/' + resource._id ]);
  }

  resourceDescription(element) {
    const description = element.doc.description || '';
    return element.doc.sourcePlanet !== this.planetConfiguration.code && element.doc.sourcePlanet ?
      `(${$localize`:sourcePlanet:source: ${element.doc.sourcePlanet}`}) ${description}` :
      description;
  }

  deleteClick(resource) {
    this.openDeleteDialog([ resource ], this.deleteResource(resource), 'single', resource.doc.title);
  }

  deleteSelected() {
    const resources = this.selection.selected.map(id => this.resources.data.find((r: any) => r._id === id));
    let amount = 'many';
    let okClick = this.deleteResources(resources);
    let displayName = '';
    if (resources.length === 1) {
      const resource: any = resources[0];
      amount = 'single';
      okClick = this.deleteResource(resource);
      displayName = resource.doc.title;
    }
    this.openDeleteDialog(resources, okClick, amount, displayName);
  }

  openDeleteDialog(resources, okClick, amount, displayName = '') {
    this.dialogGuard.open('delete-resources', () =>
      this.coursesService.coursesUsingResources(resources.map(resource => resource._id)).pipe(
        catchError(() => of([])),
        map((courses: any[]) => {
          // extraMessage renders HTML
          const titles = courses.map(course => course.courseTitle.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(', ');
          return this.dialog.open(DialogsPromptComponent, {
            data: {
              okClick,
              amount,
              changeType: 'delete',
              type: 'resource',
              displayName,
              count: resources.length,
              extraMessage: courses.length ? $localize`Used in courses: ${titles}` : '',
              extraMessageType: 'supplementary'
            }
          });
        })
      )
    ).pipe(takeUntil(this.onDestroy$)).subscribe(ref => {
      this.deleteDialog = ref;
      // Reset the message when the dialog closes
      this.deleteDialog.afterClosed().subscribe(() => {
        this.message = '';
      });
    });
  }

  deleteResource(resource) {
    const { _id: resourceId, _rev: resourceRev } = resource;
    return {
      request: this.couchService.delete(this.dbName + '/' + resourceId + '?rev=' + resourceRev).pipe(
        switchMap(data => this.removeResourceLinks([ resourceId ]).pipe(map(linksRemoved => ({ ...data, linksRemoved }))))
      ),
      onNext: (data) => {
        this.selection.deselect(resourceId);
        this.resources.data = this.resources.data.filter((res: any) => data.id !== res._id);
        this.deleteDialog.close();
        this.showDeleted(data.linksRemoved, $localize`You have deleted resource: ${resource.doc.title}`);
      },
      onError: (error) => this.planetMessageService.showAlert($localize`There was a problem deleting this resource.`)
    };
  }

  deleteResources(resources) {
    const deleteArray = createDeleteArray(resources);
    return {
      request: this.couchService.post(this.dbName + '/_bulk_docs', { docs: deleteArray }).pipe(
        switchMap((rows: any[]) => this.removeResourceLinks(rows.filter(row => row.ok).map(row => row.id))),
        map(linksRemoved => ({ linksRemoved }))
      ),
      onNext: (data) => {
        this.resourcesService.requestResourcesUpdate(this.parent);
        this.selection.clear();
        this.deleteDialog.close();
        this.showDeleted(data.linksRemoved, $localize`You have deleted ${deleteArray.length} resources`);
      },
      onError: (error) => this.planetMessageService.showAlert($localize`There was a problem deleting this resource.`)
    };
  }

  removeResourceLinks(resourceIds: string[]) {
    return this.teamsService.removeResourceLinks(resourceIds).pipe(map(() => true), catchError(() => of(false)));
  }

  // One snack bar shows at a time, so a success message would replace the alert.
  showDeleted(linksRemoved: boolean, message: string) {
    if (linksRemoved) {
      this.planetMessageService.showMessage(message);
    } else {
      this.planetMessageService.showAlert($localize`Deleted, but some team links could not be removed.`);
    }
  }

  goBack() {
    this.router.navigate([ '..' ], { relativeTo: this.route.parent });
  }

  libraryToggle(resourceIds, type) {
    if (type === 'remove') {
      const removableResourceIds = resourceIds.filter(resourceId => this.userService.shelf.resourceIds.includes(resourceId));
      if (removableResourceIds.length === 0) {
        return;
      }
      const foundResource = removableResourceIds.length === 1 ?
        (this.resources.data.find((r: any) => r._id === removableResourceIds[0]) as any) : null;
      const resourceTitle = foundResource?.doc?.title || '';
      const dialogRef = this.dialog.open(DialogsPromptComponent, {
        data: {
          changeType: 'remove',
          type: 'resource',
          amount: removableResourceIds.length === 1 ? 'single' : 'many',
          count: removableResourceIds.length,
          displayName: resourceTitle,
          okClick: {
            request: defer(() => this.resourcesService.libraryAddRemove(removableResourceIds, type)),
            onNext: () => {
              this.onSelectionChange(this.selection.selected);
              dialogRef.close();
            },
            onError: () => this.planetMessageService.showAlert($localize`There was a problem removing from myLibrary.`)
          }
        }
      });
      return;
    }
    this.dialogsLoadingService.start();
    this.resourcesService.libraryAddRemove(resourceIds, type).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.onSelectionChange(this.selection.selected);
    }, () => this.planetMessageService.showAlert($localize`There was a problem adding to myLibrary.`));
  }

  shareResource(type, resources) {
    const msg = (type === 'pull' ? 'fetch' : 'send');
    const items = resources.map(id => ({ item: this.resources.data.find((resource: any) => resource._id === id), db: this.dbName }));
    this.syncService.confirmPasswordAndRunReplicators(this.syncService.createReplicatorsArray(items, type) )
      .subscribe((response: any) => {
        this.planetMessageService.showMessage($localize`${resources.length} ${this.dbName} queued to ${msg}`);
      }, () => error => this.planetMessageService.showMessage(error));
  }

  addTagsToSelected({ selected, indeterminate }) {
    this.resourcesService.updateResourceTags(this.selection.selected, selected, indeterminate).subscribe(() => {
      this.getTags();
      this.planetMessageService.showMessage($localize`Collections updated`);
    });
  }

  onSearchChange({ items, category }) {
    this.searchSelection[category] = items;
    this.searchSelection.isEmpty = Object.entries(this.searchSelection).every(
      ([ field, val ]: any[]) => !Array.isArray(val) || val.length === 0
    );
    this.setActiveFilters();
    this.titleSearch = this.titleSearch;
  }

  private setActiveFilters() {
    this.activeFilters = [
      ...this.tagFilter.value.map(tagId => ({
        label: this.tagsService.findTag(tagId, this.tags).name,
        clear: () => this.tagFilter.setValue(this.tagFilter.value.filter(id => id !== tagId))
      })),
      ...searchSelectionFilters(resourcesSearchCategories, this.searchSelection, event => this.onSearchChange(event))
    ];
  }

  toggleFilters() {
    this.showFilters = !this.showFilters;
  }

  resetFilter() {
    this.tagFilter.setValue([]);
    Object.keys(this.searchSelection).forEach(key => this.searchSelection[key] = []);
    if (this.searchComponent) {
      this.searchComponent.reset();
    }
    this.setActiveFilters();
    this.titleSearch = '';
  }

  recordSearch(complete = false) {
    if (this.resources.filter !== '') {
      this.searchService.recordSearch({
        text: this.titleSearch,
        type: this.dbName,
        filter: { ...this.searchSelection, tags: this.tagFilter.value }
      }, complete);
    }
  }

  // Returns a space to fill the MatTable filter field so filtering runs for dropdowns when
  // search text is deleted, but does not run when there are no active filters.
  dropdownsFill() {
    return this.tagFilter.value.length > 0 ||
      Object.entries(this.searchSelection).findIndex(([ field, val ]: any[]) => val.length > 0) > -1 ||
      this.myView !== undefined ?
      ' ' : '';
  }

  addTag(tag: string) {
    if (tag.trim()) {
      this.tagFilter.setValue([ tag ]);
    }
  }

  openSendResourceDialog() {
    this.dialogGuard.open('send-resource', () =>
      this.dialogsListService.getListAndColumns('communityregistrationrequests', { registrationRequest: 'accepted' }).pipe(
        map(planet => this.dialog.open(DialogsListComponent, {
          data: {
            okClick: this.sendResource().bind(this),
            filterPredicate: filterSpecificFields([ 'name' ]),
            allowMulti: true,
            ...planet
          },
          maxHeight: '500px', width: '600px', autoFocus: false
        }))
      )
    ).pipe(takeUntil(this.onDestroy$)).subscribe(ref => this.dialogRef = ref);
  }

  sendResource() {
    return (selectedPlanets: any) => {
      const items = this.selection.selected.map(id => findByIdInArray(this.resources.data, id));
      this.dialogsLoadingService.start();
      this.syncService.createChildPullDoc(items, 'resources', selectedPlanets).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe(() => {
        const childType = {
          center: selectedPlanets.length > 1 ? 'nations' : 'nation',
          nation: selectedPlanets.length > 1 ? 'communities' : 'community'
        }[this.planetType];
        this.planetMessageService.showMessage($localize`Resources queued to push to ${childType}.`);
        this.dialogRef.close();
      }, () => this.planetMessageService.showAlert($localize`There was an error sending these resources`));
    };
  }

  onSelectionChange(selected) {
    const { inShelf, notInShelf } = this.userService.countInShelf(selected, 'resourceIds');
    this.selectedAdded = inShelf;
    this.selectedNotAdded = notInShelf;
    this.selectedSync = selected.filter(id => this.hasAttachment(id));
  }

  hasAttachment(id: string) {
    return this.resources.data.find((resource: any) => resource._id === id && hasResourceFile(resource.doc));
  }

  toggleRow(element: any) {
    this.expandedElement = this.expandedElement === element ? null : element;
  }

  isExpanded(element: any): boolean {
    return this.expandedElement === element;
  }

  formatLevels(levels: string | string[] = []): string {
    const arr = Array.isArray(levels) ? levels : String(levels).split(',');
    return arr.map(s => s.trim()).filter(Boolean)
      .map(value => levelList.find(option => option.value === value)?.label || value)
      .join(', ');
  }

}
