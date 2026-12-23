import { Component, OnInit, AfterViewInit, ViewChild, OnDestroy, Input, OnChanges, ViewEncapsulation } from '@angular/core';
import {
  MatDialog, MatDialogRef
} from '@angular/material/dialog';
import { MatPaginator } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef,
  MatCell, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { SelectionModel } from '@angular/cdk/collections';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Subject, defer, of } from 'rxjs';
import { map, switchMap, takeUntil, catchError, finalize, distinctUntilChanged, filter } from 'rxjs/operators';
import { NgTemplateOutlet, NgClass, DatePipe } from '@angular/common';
import { MatToolbarRow } from '@angular/material/toolbar';
import { MatIconButton, MatButton, MatMiniFabButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/core';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatTooltip } from '@angular/material/tooltip';
import { MatChipSet, MatChip } from '@angular/material/chips';

import {
  filterSpecificFields, composeFilterFunctions, createDeleteArray, filterTags,
  commonSortingDataAccessor, filterShelf, trackById, filterIds, filterAdvancedSearch, filterSpecificFieldsHybrid
} from '@shared/tables/table.helpers';
import { PaginatedSelection } from '@shared/tables/paginated-selection.helpers';
import { CertificationsService } from '@shared/certifications/certifications.service';
import { languages } from '@shared/language/languages';
import { SyncService } from '@shared/database/sync.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogsListComponent } from '@shared/dialogs/dialogs-list.component';
import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { dedupeShelfReduce, findByIdInArray } from '@shared/utils';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { TagsService, rerouteCollections, routeCollections } from '@shared/forms/tags/tags.service';
import { PlanetTagInputComponent } from '@shared/forms/tags/planet-tag-input.component';
import { SearchService } from '@shared/search/search.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { coverUrl } from '@shared/ui/cover';
import { PlanetFilteredAmountComponent } from '@shared/tables/planet-filtered-amount.component';
import { ListToolbarComponent, ActiveFilter, searchSelectionFilters } from '@shared/tables/list-toolbar.component';
import { ListActionsComponent } from '@shared/tables/list-actions.component';
import { PlanetTagSelectedInputComponent } from '@shared/forms/tags/planet-tag-selected-input.component';
import { AuthorizedRolesDirective } from '@shared/auth/authorized-roles.directive';
import { PlanetMarkdownPreviewComponent } from '@shared/markdown/planet-markdown-preview.component';
import { PlanetLocalStatusComponent } from '@shared/database/planet-local-status.component';
import { PlanetRatingDialogDirective } from '@shared/ratings/planet-rating-dialog.component';
import { LanguageLabelComponent } from '@shared/language/language-label.component';
import { PlanetRatingComponent } from '@shared/ratings/planet-rating.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { SearchFieldComponent } from '@shared/search/search-field.component';

import * as constants from './courses.constants';
import { CoursesService } from './courses.service';
import { CoursesSearchComponent, coursesSearchCategories } from './search-courses/courses-search.component';
import { CoursesProgressBarComponent } from './progress-courses/courses-progress-bar.component';
import { FeedbackDirective } from '../feedback/feedback.directive';
import { SubmissionsService } from '../submissions/submissions.service';
import { stepProgress } from './courses.utils';

@Component({
  selector: 'planet-courses',
  templateUrl: './courses.component.html',
  styleUrls: ['./courses.scss'],
  encapsulation: ViewEncapsulation.None,
  host: {
    '[class.embedded]': 'isForm'
  },
  imports: [
    MatOption,
    MatSelect,
    ListToolbarComponent,
    ListActionsComponent,
    MatToolbarRow,
    MatIconButton,
    MatIcon,
    MatFormField,
    PlanetTagInputComponent,
    ReactiveFormsModule,
    NgTemplateOutlet,
    CoursesSearchComponent,
    MatButton,
    MatLabel,
    NgClass,
    MatMiniFabButton,
    RouterLink,
    PlanetFilteredAmountComponent,
    PlanetTagSelectedInputComponent,
    MatMenuTrigger,
    MatMenu,
    AuthorizedRolesDirective,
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
    CoursesProgressBarComponent,
    MatChipSet,
    MatChip,
    PlanetMarkdownPreviewComponent,
    PlanetLocalStatusComponent,
    FeedbackDirective,
    PlanetRatingDialogDirective,
    LanguageLabelComponent,
    PlanetRatingComponent,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatNoDataRow,
    MatPaginator,
    DatePipe,
    TruncateTextPipe,
    SearchFieldComponent
  ]
})

export class CoursesComponent implements OnInit, OnChanges, AfterViewInit, OnDestroy {
  isLoading = true;
  loadFailed = false;
  selection = new SelectionModel(true, []);
  pageSelection = new PaginatedSelection(this.selection);
  selectedNotEnrolled = 0;
  selectedEnrolled = 0;
  selectedLocal = 0;
  get tableData() {
    return this.courses;
  }
  courses = new MatTableDataSource();
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(MatPaginator) paginator: MatPaginator;
  @ViewChild(CoursesSearchComponent) searchComponent: CoursesSearchComponent;
  @Input() isDialog = false;
  @Input() isForm = false;
  @Input() displayedColumns = [ 'select', 'courseTitle', 'info', 'createdDate', 'rating' ];
  @Input() excludeIds = [];
  @Input() includeIds: string[] = [];
  @Input() requireSteps = false;
  dialogRef: MatDialogRef<DialogsListComponent> | null = null;
  message = '';
  deleteDialog: any;
  readonly dbName = 'courses';
  parent = this.route.snapshot.data.parent;
  planetConfiguration = this.stateService.configuration;
  getOpts = this.parent ? { domain: this.planetConfiguration.parentDomain } : {};
  languages: any = languages;
  gradeOptions: any = constants.gradeLevels;
  subjectOptions: any = constants.subjectLevels;
  filter = {
    'doc.languageOfInstruction': '',
    'doc.gradeLevel': '',
    'doc.subjectLevel': ''
  };
  filterIds = { ids: [] };
  readonly myCoursesFilter: { value: 'on' | 'off' } = { value: this.route.snapshot.data.myCourses === true ? 'on' : 'off' };
  #titleSearch = '';
  get titleSearch(): string {
    return this.#titleSearch;
  }
  set titleSearch(value: string) {
    // When setting the titleSearch, also set the courses filter
    this.courses.filter = value ? value : this.dropdownsFill();
    this.#titleSearch = value;
    this.recordSearch();
  }
  user = this.userService.get();
  userShelf: any = [];
  private onDestroy$ = new Subject<void>();
  planetType = this.planetConfiguration.planetType;
  isAuthorized = false;
  tagFilter = new FormControl<string[]>([], { nonNullable: true });
  tags: any[] = [];
  searchSelection: any = { isEmpty: true };
  filterPredicate = composeFilterFunctions([
    filterAdvancedSearch(this.searchSelection),
    filterTags(this.tagFilter),
    filterSpecificFieldsHybrid([ 'doc.courseTitle' ]),
    filterShelf(this.myCoursesFilter, 'admission'),
    filterIds(this.filterIds)
  ]);
  trackById = trackById;
  readonly isMobile = this.deviceInfoService.isMobile;
  readonly isTabletOrSmaller = this.deviceInfoService.isTabletOrSmaller;
  showFilters = false;
  get showInlineFilters() {
    return this.showFilters && !this.isTabletOrSmaller();
  }
  activeFilters: ActiveFilter[] = [];
  expandedElement: any = null;
  certifications: any[] = [];
  attemptedTests: Set<string> | undefined;

  constructor(
    private couchService: CouchService,
    private coursesService: CoursesService,
    private dialog: MatDialog,
    private dialogsListService: DialogsListService,
    private planetMessageService: PlanetMessageService,
    private router: Router,
    private route: ActivatedRoute,
    private userService: UserService,
    private syncService: SyncService,
    private stateService: StateService,
    private dialogsLoadingService: DialogsLoadingService,
    public dialogGuard: DialogGuardService,
    private tagsService: TagsService,
    private searchService: SearchService,
    private deviceInfoService: DeviceInfoService,
    private certificationsService: CertificationsService,
    private submissionsService: SubmissionsService
  ) {
    this.userService.shelfChange$.pipe(takeUntil(this.onDestroy$))
      .subscribe((shelf: any) => {
        this.userShelf = this.userService.shelf;
        this.courses.data = this.setupList(this.courses.data, shelf.courseIds);
      });
    this.dialogsLoadingService.start();
  }

  ngOnInit() {
    if (!this.isDialog && !this.isForm) {
      this.route.paramMap.pipe(takeUntil(this.onDestroy$)).subscribe(params => this.tagFilter.setValue(routeCollections(params)));
    }
    this.titleSearch = '';
    this.getCourses();
    if (!this.isForm) {
      this.getTags();
    }
    this.userShelf = this.userService.shelf;
    this.courses.filterPredicate = this.filterPredicate;
    this.courses.sortingDataAccessor = commonSortingDataAccessor;
    this.pageSelection.connect(this.courses, this.onDestroy$, { keepFilteredOut: this.isDialog });
    this.coursesService.coursesListener$(this.parent).pipe(
      takeUntil(this.onDestroy$),
      switchMap((courses: any) => this.parent && courses !== undefined ?
        this.couchService.localComparison(this.dbName, courses) : of(courses)
      )
    ).subscribe((courses: any) => {
      if (courses === undefined) {
        return;
      }
      // Sort in descending createdDate order, so the new courses can be shown on the top
      courses.sort((a, b) => b.doc.createdDate - a.doc.createdDate);
      this.userShelf = this.userService.shelf;
      this.courses.data = this.setupList(courses, this.userShelf.courseIds)
        .filter((course: any) => this.excludeIds.indexOf(course._id) === -1)
        .filter((course: any) => !this.requireSteps || course.doc.steps?.length > 0);
      this.stopLoading();
    }, () => this.stopLoading());
    this.stateService.couchStateListener(this.dbName).pipe(
      filter(({ planetField }) => planetField === (this.parent ? 'parent' : 'local')),
      takeUntil(this.onDestroy$)
    ).subscribe(({ failed }) => {
      if (failed === true && !this.loadFailed) {
        this.planetMessageService.showAlert($localize`There was a problem getting courses.`);
      }
      this.loadFailed = failed === true;
    });
    this.selection.changed.subscribe(({ source }) => {
      this.countSelectNotEnrolled(source.selected);
    });
    this.couchService.checkAuthorization('courses').subscribe((isAuthorized) => this.isAuthorized = isAuthorized);
    if (!this.parent && !this.isDialog && !this.isForm) {
      this.submissionsService.attemptedTests().pipe(takeUntil(this.onDestroy$))
        .subscribe(attemptedTests => this.attemptedTests = attemptedTests);
      this.certificationsService.getCertifications().pipe(
        catchError(() => of([])),
        takeUntil(this.onDestroy$)
      ).subscribe((certifications: any[]) => {
        this.certifications = certifications;
        this.courses.data.forEach((course: any) => course.inCertification = this.isInCertification(course._id));
      });
    }
    this.tagFilter.valueChanges.pipe(distinctUntilChanged((previous, current) => previous.join() === current.join())).subscribe((tags) => {
      this.setActiveFilters();
      this.titleSearch = this.titleSearch;
      if (!this.isDialog && !this.isForm) {
        rerouteCollections(this.router, tags);
      }
    });
  }

  ngOnChanges() {
    this.filterIds.ids = this.includeIds;
    this.titleSearch = this.titleSearch;
  }

  ngOnDestroy() {
    this.stopLoading();
    this.onDestroy$.next();
    this.onDestroy$.complete();
    this.recordSearch(true);
  }

  setupList(courseRes, myCourses) {
    return courseRes.map((course: any) => {
      const myCourseIndex = myCourses.findIndex(courseId => course._id === courseId);
      course.canManage = this.coursesService.canManageCourse(course.doc);
      course.admission = myCourseIndex > -1;
      course.inCertification = this.isInCertification(course._id);
      course.isCompleted = course.doc.steps?.length > 0 &&
        this.certificationsService.isCourseCompleted(course, this.user);
      return course;
    });
  }

  private isInCertification(courseId: string): boolean {
    return this.certifications.some(certification => certification.courseIds?.includes(courseId));
  }

  // The listener emits on every update, so only the first emission ends the constructor's start()
  private stopLoading() {
    if (this.isLoading) {
      this.isLoading = false;
      this.dialogsLoadingService.stop();
    }
  }

  getCourses() {
    this.coursesService.requestCourses(this.parent);
  }

  getTags() {
    this.tagsService.getTags(this.dbName, this.parent).subscribe(tags => this.setTags(tags));
  }

  setTags(tags: any[]) {
    this.tags = tags;
    const knownTags = this.tagFilter.value.filter(tagId => tags.some(tag => tag._id === tagId));
    if (knownTags.length < this.tagFilter.value.length) {
      this.tagFilter.setValue(knownTags);
    } else {
      this.setActiveFilters();
    }
  }

  ngAfterViewInit() {
    this.courses.sort = this.sort;
    this.courses.paginator = this.paginator;
  }

  searchFilter(filterValue: string) {
    this.courses.filter = filterValue;
  }

  updateCourse(course) {
    const { _id: courseId } = course;
    this.router.navigate([ '/courses/update/' + course._id ]);
  }

  deleteClick(course) {
    this.openDeleteDialog(this.deleteCourse(course), 'single', course.courseTitle, [ course._id ]);
  }

  deleteSelected() {
    const selected = this.selection.selected.map(courseId => findByIdInArray(this.courses.data, courseId).doc);
    let amount = 'many';
    let okClick = this.deleteCourses(selected);
    let displayName = '';
    if (selected.length === 1) {
      const course = selected[0];
      amount = 'single';
      okClick = this.deleteCourse(course);
      displayName = course.courseTitle;
    }
    this.openDeleteDialog(okClick, amount, displayName, this.selection.selected);
  }

  openDeleteDialog(okClick, amount, displayName = '', courseIds: string[]) {
    this.dialogGuard.open('delete-courses', () => this.certificationsService.certificationsRequiring(courseIds).pipe(
      // extraMessage renders HTML
      map((certifications: any[]) => certifications.map(({ name }) => name.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join(', ')),
      map(names => names ? $localize`Required by certifications: ${names}` : ''),
      catchError(() => of($localize`Could not check whether certifications require this.`)),
      map(extraMessage => this.dialog.open(DialogsPromptComponent, {
        data: {
          okClick,
          amount,
          changeType: 'delete',
          type: 'course',
          displayName,
          count: courseIds.length,
          extraMessage,
          extraMessageType: 'supplementary'
        }
      }))
    )).pipe(takeUntil(this.onDestroy$)).subscribe(ref => {
      this.deleteDialog = ref;
      // Reset the message when the dialog closes
      this.deleteDialog.afterClosed().subscribe(() => {
        this.message = '';
      });
    });
  }

  deleteCourse(course) {
    const { _id: courseId, _rev: courseRev } = course;
    return {
      request: this.couchService.delete('courses/' + courseId + '?rev=' + courseRev),
      onNext: (data) => {
        this.selection.deselect(course._id);
        // It's safer to remove the item from the array based on its id than to splice based on the index
        this.courses.data = this.courses.data.filter((c: any) => data.id !== c._id);
        this.getCourses();
        this.deleteDialog.close();
        this.planetMessageService.showMessage($localize`Course deleted: ${course.courseTitle}`);
      },
      onError: (error) => this.planetMessageService.showAlert($localize`There was a problem deleting this course.`)
    };
  }

  deleteCourses(courses) {
    const deleteArray = createDeleteArray(courses);
    return {
      request: this.couchService.post(this.dbName + '/_bulk_docs', { docs: deleteArray }),
      onNext: (data: any) => {
        this.getCourses();
        this.selection.clear();
        this.deleteDialog.close();
        this.planetMessageService.showMessage($localize`You have deleted ${deleteArray.length} courses`);
      },
      onError: (error) => this.planetMessageService.showAlert($localize`There was a problem deleting courses.`)
    };
  }

  goBack() {
    this.router.navigate([ '..' ], { relativeTo: this.route.parent });
  }

  enrollLeaveToggle(courseIds, type) {
    if (type === 'remove') {
      const enrolledIds = courseIds.filter(id => this.userService.shelf.courseIds.includes(id));
      if (enrolledIds.length === 0) {
        this.planetMessageService.showMessage($localize`None of the selected courses are in myCourses.`);
        return;
      }
      const dialogRef = this.dialog.open(DialogsPromptComponent, {
        data: {
          changeType: 'leave',
          type: 'course',
          amount: enrolledIds.length === 1 ? 'single' : 'many',
          count: enrolledIds.length,
          displayName: enrolledIds.length === 1 ?
            this.coursesService.getCourseNameFromId(enrolledIds[0], this.parent) || $localize`Selected course` : '',
          okClick: {
            request: defer(() => this.coursesService.courseAdmissionMany(enrolledIds, type, this.parent)),
            onNext: () => {
              this.userShelf = this.userService.shelf;
              this.courses.data = this.setupList(this.courses.data, this.userShelf.courseIds);
              this.countSelectNotEnrolled(this.selection.selected);
              dialogRef.close();
            },
            onError: () => dialogRef.close()
          }
        }
      });
      return;
    }
    const validIds = courseIds.filter(id => this.hasSteps(id));
    this.dialogsLoadingService.start();
    this.coursesService.courseAdmissionMany(validIds, type, this.parent).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.userShelf = this.userService.shelf;
      this.courses.data = this.setupList(this.courses.data, this.userShelf.courseIds);
      this.countSelectNotEnrolled(this.selection.selected);
    }, (error) => ((error)));
  }

  countSelectNotEnrolled(selected: any) {
    const { inShelf, notInShelf } = this.userService.countInShelf(selected.filter(id => this.hasSteps(id)), 'courseIds');
    this.selectedEnrolled = inShelf;
    this.selectedNotEnrolled = notInShelf;
    this.selectedLocal = selected.filter(id => this.isLocalOrNation(id)).length;
  }

  hasSteps(id: string) {
    return this.courses.data.find((course: any) => course._id === id && course.doc.steps.length > 0);
  }

  isLocalOrNation(id: string) {
    return this.courses.data.find((course: any) =>
      course._id === id && (course.doc.sourcePlanet === this.planetConfiguration.code || this.planetConfiguration.parentCode === 'earth')
    );
  }

  onFilterChange(filterValue: string, field: string) {
    this.filter[field] = filterValue === 'All' ? '' : filterValue;
    // titleSearch set runs dropdownsFill and recordSearch
    this.titleSearch = this.titleSearch;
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
      ...searchSelectionFilters(coursesSearchCategories, this.searchSelection, event => this.onSearchChange(event))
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
    if (this.courses.filter !== '') {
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
      this.myCoursesFilter.value === 'on' ||
      this.includeIds.length > 0 ?
      ' ' : '';
  }

  updateShelf(newShelf, message: string) {
    this.couchService.put('shelf/' + this.user._id, newShelf).subscribe((res) => {
      newShelf._rev = res.rev;
      this.userService.shelf = newShelf;
      this.setupList(this.courses.data, this.userShelf.courseIds);
      this.planetMessageService.showMessage($localize`${message} myCourses`);
    }, (error) => (error));
  }

  addToCourse(courses) {
    const currentShelf = this.userService.shelf;
    const courseIds = courses.map((data) => data._id).concat(currentShelf.courseIds).reduce(dedupeShelfReduce, []);
    const message = courses.length === 1 ?
      $localize`${courses[0].courseTitle} have been added to` :
      $localize`${courses.length} courses have been added to`;
    this.updateShelf(Object.assign({}, currentShelf, { courseIds }), message);
  }

  courseToggle(courseId, type) {
    if (this.isForm) {
      return;
    }
    const courseTitle = this.coursesService.getCourseNameFromId(courseId, this.parent) || $localize`this course`;
    if (type === 'resign') {
      const dialogRef = this.dialog.open(DialogsPromptComponent, {
        data: {
          changeType: 'leave',
          type: 'course',
          displayName: courseTitle,
          okClick: {
            request: defer(() => this.coursesService.courseResignAdmission(courseId, type, courseTitle)),
            onNext: () => {
              this.userShelf = this.userService.shelf;
              this.courses.data = this.setupList(this.courses.data, this.userShelf.courseIds);
              this.countSelectNotEnrolled(this.selection.selected);
              dialogRef.close();
            },
            onError: () => dialogRef.close()
          }
        }
      });
      return;
    }
    this.dialogsLoadingService.start();
    this.coursesService.courseResignAdmission(courseId, type, courseTitle).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.userShelf = this.userService.shelf;
      this.courses.data = this.setupList(this.courses.data, this.userShelf.courseIds);
      this.countSelectNotEnrolled(this.selection.selected);
    }, (error) => ((error)));
  }

  shareLocal(selectedIds) {
    const localSelections = selectedIds.filter(id => this.isLocalOrNation(id) !== undefined);
    this.shareCourse('push', localSelections);
  }

  shareCourse(type, courseIds) {
    const courses = courseIds.map(courseId => ({ item: findByIdInArray(this.courses.data, courseId), db: this.dbName }));
    const msg = (type === 'pull' ? 'fetch' : 'send');
    const parentType = type === 'pull' ? 'parent' : 'local';
    this.dialogGuard.run('share-course', () => this.syncService.replicatorsArrayWithTags(courses, type, parentType).pipe(
      switchMap(replicators => this.syncService.confirmPasswordAndRunReplicators(replicators))
    )).subscribe(() => {
      this.planetMessageService.showMessage($localize`${courses.length} ${this.dbName} queued to ${msg}`);
    }, () => error => this.planetMessageService.showMessage(error));
  }

  openSendCourseDialog() {
    this.dialogGuard.open('send-course', () =>
      this.dialogsListService.getListAndColumns('communityregistrationrequests', { registrationRequest: 'accepted' }).pipe(
        map(planet => this.dialog.open(DialogsListComponent, {
          data: {
            okClick: this.sendCourse().bind(this),
            filterPredicate: filterSpecificFields([ 'name' ]),
            allowMulti: true,
            ...planet
          },
          maxHeight: '500px', width: '600px', autoFocus: false
        }))
      )
    ).pipe(takeUntil(this.onDestroy$)).subscribe(ref => this.dialogRef = ref);
  }

  sendCourse() {
    return (selected: any) => {
      const coursesToSend = this.selection.selected.map(id => findByIdInArray(this.courses.data, id));
      this.dialogsLoadingService.start();
      this.syncService.createChildPullDoc(coursesToSend, 'courses', selected).pipe(
        finalize(() => this.dialogsLoadingService.stop())
      ).subscribe(() => {
        const childType = {
          center: selected.length > 1 ? 'nations' : 'nation',
          nation: selected.length > 1 ? 'communities' : 'community'
        }[this.planetType];
        this.planetMessageService.showMessage($localize`Courses queued to push to ${childType}.`);
        this.dialogRef.close();
      }, () => this.planetMessageService.showAlert($localize`There was an error sending these courses`));
    };
  }

  addTagsToSelected({ selected, indeterminate }) {
    this.tagsService.updateManyTags(
      this.courses.data, this.dbName, { selectedIds: this.selection.selected, tagIds: selected, indeterminateIds: indeterminate }
    ).subscribe(() => {
      this.getTags();
      this.getCourses();
      this.planetMessageService.showMessage($localize`Collections updated`);
    });
  }

  addTag(tag: string) {
    if (tag.trim() && !this.isForm) {
      this.tagFilter.setValue([ tag ]);
    }
  }

  coverImageUrl(course: any): string {
    return coverUrl(this.dbName, course, this.parent ? this.planetConfiguration.parentDomain : undefined);
  }

  completedSteps(element: any): number {
    return element.doc.steps.filter((_: any, index: number) => stepProgress(element.progress, index + 1)?.passed).length;
  }

  toggleRow(element: any) {
    this.expandedElement = this.expandedElement === element ? null : element;
  }

  isExpanded(element: any): boolean {
    return this.expandedElement === element;
  }

}
