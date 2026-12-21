import {
  Component, OnInit, ViewChild, AfterViewChecked, OnDestroy, Input, Output, EventEmitter, Injector, afterNextRender
} from '@angular/core';
import { MatPaginator } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, takeUntil } from 'rxjs/operators';
import { Subject, Subscription, of, zip } from 'rxjs';
import { NgClass, DatePipe, KeyValuePipe } from '@angular/common';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuContent, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatSelect } from '@angular/material/select';
import { MatOption } from '@angular/material/autocomplete';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';
import { MatChipSet, MatChip } from '@angular/material/chips';
import { FormsModule, NonNullableFormBuilder } from '@angular/forms';
import { MatDateRangeInput, MatStartDate, MatEndDate, MatDatepickerToggle, MatDateRangePicker } from '@angular/material/datepicker';

import {
  composeFilterFunctions, filterDropdowns, dropdownsFill, filterSpecificFieldsByWord, filterSpecificFieldsHybrid
} from '@shared/tables/table.helpers';
import { appSourceLabel } from '@shared/android/app-source';
import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { CsvService } from '@shared/export/csv.service';
import { StateService } from '@shared/state.service';
import { ListToolbarComponent, ActiveFilter } from '@shared/tables/list-toolbar.component';
import { ListActionsComponent } from '@shared/tables/list-actions.component';
import { ViewSwitchComponent, ViewSwitchOption } from '@shared/tables/view-switch.component';
import { PlanetFilteredAmountComponent } from '@shared/tables/planet-filtered-amount.component';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { SearchFieldComponent } from '@shared/search/search-field.component';
import { formatDate, parseDate } from '@shared/utils';

import { SubmissionsService, SurveyPdfOptions, submissionTeamId } from './submissions.service';
import { AnswerPick, SubmissionsResultsComponent } from './submissions-results.component';
import { SubmissionsDataComponent } from './submissions-data.component';
import { SubmissionsAnalysisComponent } from './submissions-analysis.component';
import { SurveyAnalysisService, isOutdated } from './survey-analysis.service';
import { AnswerFilter, AnswerQuestion, SurveyAnswerFiltersComponent } from './survey-answer-filters.component';
import { chartableQuestionIndexes, choiceOptions, choicePicker } from './survey-aggregates';
import { CoursesService } from '../courses/courses.service';
import { endOfDay, startOfDay } from '../manager-dashboard/reports/reports.utils';

const columnsByFilterAndMode = {
  exam: {
    grade: [ 'name', 'courseTitle', 'docSource', 'stepNum', 'status', 'grade', 'user', 'lastUpdateTime', 'gradeTime' ],
    survey: [ 'name', 'courseTitle', 'docSource', 'stepNum', 'status', 'grade', 'lastUpdateTime', 'gradeTime' ]
  },
  survey: {
    grade: [ 'name', 'courseTitle', 'docSource', 'stepNum', 'status', 'user', 'lastUpdateTime' ],
    survey: [ 'name', 'courseTitle', 'docSource', 'stepNum', 'status', 'lastUpdateTime' ]
  }
};
const parseAnswerFilters = (values: string[]): AnswerFilter[] => {
  const choiceIds = new Map<number, string[]>();
  values.forEach(value => {
    const [ number, choiceId ] = value.split(':');
    const question = Number(number) - 1;
    if (Number.isInteger(question) && question >= 0 && choiceId) {
      choiceIds.set(question, [ ...(choiceIds.get(question) ?? []), choiceId ]);
    }
  });
  return [ ...choiceIds ].map(([ question, ids ]) => ({ question, choiceIds: ids }));
};

const surveyResultsColumns = [ 'name', 'team', 'docSource', 'status', 'user', 'lastUpdateTime' ];
export const surveyResultFields = [
  '_id', 'answers', 'user', 'team', 'type', 'status', 'lastUpdateTime', 'source', 'app', 'androidId', 'parentId',
  'parent._id', 'parent.name', 'parent.teamId'
];

@Component({
  selector: 'planet-submissions',
  templateUrl: './submissions.component.html',
  styleUrls: ['./submission.scss'],
  imports: [
    ListToolbarComponent,
    ListActionsComponent,
    ViewSwitchComponent,
    PlanetFilteredAmountComponent,
    MatToolbar,
    MatIconButton,
    MatButton,
    MatIcon,
    MatMenu,
    MatMenuContent,
    MatMenuItem,
    MatMenuTrigger,
    MatTooltip,
    MatFormField,
    MatLabel,
    MatSuffix,
    MatSelect,
    MatOption,
    MatButtonToggleGroup,
    MatButtonToggle,
    NgClass,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatSortHeader,
    MatCellDef,
    MatCell,
    MatChipSet,
    MatChip,
    RouterLink,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatNoDataRow,
    MatPaginator,
    DatePipe,
    KeyValuePipe,
    FormsModule,
    MatDateRangeInput,
    MatStartDate,
    MatEndDate,
    MatDatepickerToggle,
    MatDateRangePicker,
    SubmissionsResultsComponent,
    SubmissionsDataComponent,
    SubmissionsAnalysisComponent,
    SurveyAnswerFiltersComponent,
    SearchFieldComponent
  ]
})
export class SubmissionsComponent implements OnInit, AfterViewChecked, OnDestroy {

  @Input() isDialog = false;
  @Input() parentId: string;
  @Input() courseId: string;
  @Input() courseTitle: string;
  @Input() showCourseHeader = false;
  @Input() displayedColumns = [ 'name', 'courseTitle', 'stepNum', 'status', 'user', 'lastUpdateTime', 'gradeTime' ];
  @Output() submissionClick = new EventEmitter<any>();
  @Output() backClick = new EventEmitter<void>();
  @ViewChild(MatPaginator) paginator: MatPaginator;
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(SubmissionsDataComponent) dataView: SubmissionsDataComponent;
  @ViewChild(SubmissionsResultsComponent) surveyResults: SubmissionsResultsComponent;
  submissions = new MatTableDataSource();
  onDestroy$ = new Subject<void>();
  statusOptions: any = [
    { text: $localize`Pending`, value: 'pending' },
    { text: $localize`Not Graded`, value: 'requires grading' },
    { text: $localize`Completed`, value: 'complete' }
  ];
  mode = 'grade';
  filter = {
    type: 'exam',
    status: 'requires grading'
  };
  activeFilters: ActiveFilter[] = [];
  defaultType = 'exam';
  surveyId: string | null = null;
  surveyView: 'responses' | 'charts' | 'data' | 'analysis' = 'responses';
  readonly surveyViews: ViewSwitchOption<SubmissionsComponent['surveyView']>[] = [
    { value: 'responses', label: $localize`Responses`, icon: 'view_list' },
    { value: 'charts', label: $localize`Charts`, icon: 'insert_chart' },
    { value: 'data', label: $localize`Data`, icon: 'grid_on' },
    ...(this.userService.isBetaEnabled() ? [ { value: 'analysis' as const, label: $localize`Analysis`, icon: 'lightbulb_outline' } ] : [])
  ];
  readonly isMobile = this.deviceInfoService.isMobile;
  surveyFilter: { from: Date | null, to: Date | null, teamId: string } = { from: null, to: null, teamId: '' };
  surveyAnswers: AnswerFilter[] = [];
  answerQuestions: AnswerQuestion[] = [];
  private answerMatchers: ((submission) => boolean)[] = [];
  teamNames = new Map<string, string>();
  copyCount = 0;
  private surveyRequest: Subscription;
  survey: any;
  chartedQuestions: number[] = [];
  isSurveyResultsRoute = false;
  routeTeamId: string | null = null;
  searchValue = '';

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private submissionsService: SubmissionsService,
    private userService: UserService,
    private coursesService: CoursesService,
    private stateService: StateService,
    private dialogsLoadingService: DialogsLoadingService,
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private dialogsFormService: DialogsFormService,
    private fb: NonNullableFormBuilder,
    private csvService: CsvService,
    private deviceInfoService: DeviceInfoService,
    private surveyAnalysisService: SurveyAnalysisService,
    private injector: Injector
  ) {
    this.dialogsLoadingService.start();
    this.surveyId = this.route.snapshot.paramMap.get('surveyId');
    this.isSurveyResultsRoute = !!this.surveyId;
    this.routeTeamId = this.route.snapshot.paramMap.get('teamId');
  }

  ngOnInit() {
    this.setMode();
    this.onFilterChange(this.surveyId ? 'survey' : this.route.snapshot.paramMap.get('type') || 'exam', 'type');
    if (this.mode === 'survey') {
      this.onFilterChange('survey', 'type');
    } else if (this.mode === 'review') {
      this.filter.status = '';
    }
    if (this.filter.type === 'survey') {
      this.filter.status = '';
    }
    this.defaultType = this.filter.type;
    this.setActiveFilters();
    if (this.surveyId) {
      this.route.queryParamMap.pipe(takeUntil(this.onDestroy$)).subscribe(query => {
        const teamId = this.routeTeamId ? '' : query.get('team') ?? '';
        this.surveyFilter = { from: parseDate(query.get('from')), to: parseDate(query.get('to')), teamId };
        this.setSurveyAnswers(parseAnswerFilters(query.getAll('answer')));
        this.submissions.filter = this.submissions.filter || ' ';
        this.setActiveFilters();
      });
    }
    this.coursesService.requestCourses();
    zip(
      this.submissionsService.submissionsUpdated$,
      this.coursesService.coursesListener$()
    ).pipe(
      takeUntil(this.onDestroy$)
    ).subscribe(([ submissions, courses ]) => {
      let normalized = submissions.filter(data => data.user && data.type !== 'photo' && data.parent);

      if (!this.isSurveyResultsRoute) {
        const firstIndexMap = new Map<string, number>();
        normalized = normalized.reduce((sList, s1) => {
          const userId = s1.user?._id;
          const isSurvey = s1.type === 'survey';
          const key = isSurvey && userId ? `${s1.parentId}|${userId}` : null;
          let sIndex = -1;
          if (key) {
            const existingIndex = firstIndexMap.get(key);
            if (existingIndex !== undefined) {
              sIndex = existingIndex;
            }
          }

          if (!userId || !isSurvey || sIndex === -1) {
            if (key && !firstIndexMap.has(key)) {
              firstIndexMap.set(key, sList.length);
            }
            sList.push(s1);
          } else if ((s1.parent.updatedDate || 0) > (sList[sIndex].parent.updatedDate || 0)) {
            sList[sIndex] = s1;
          }
          return sList;
        }, []);
      }

      submissions = normalized.map(submission => this.appendCourseInfo(submission, courses));
      submissions.sort((a, b) => b.lastUpdateTime - a.lastUpdateTime);
      this.submissions.data = submissions.map(submission => ({
        ...submission,
        submittedBy: this.submissionsService.submissionName(submission.user),
        docSource: appSourceLabel(submission)
      }));
      this.dialogsLoadingService.stop();
      this.applyFilter('');
      if (this.surveyId && !this.routeTeamId) {
        this.loadTeamNames(this.submissions.data);
      }
    });
    this.submissionsService.updateSubmissions(this.submissionQuery());
    this.setupTable();
    if (this.surveyId) {
      this.loadSurvey();
    }
    if (this.surveyId && !this.routeTeamId) {
      this.couchService.findAll('exams', findDocuments({ sourceSurveyId: this.surveyId }, [ '_id' ])).subscribe(copies => {
        this.copyCount = copies.length;
      });
    }
  }

  private loadSurvey() {
    this.surveyRequest = this.couchService.get(`exams/${this.surveyId}`).pipe(
      catchError(() => this.couchService.post('submissions/_find', findDocuments({ 'parent._id': this.surveyId }, [ 'parent' ], 0, 1)).pipe(
        map(({ docs: [ submission ] }) => submission.parent)
      ))
    ).subscribe(
      survey => {
        this.survey = survey;
        this.chartedQuestions = chartableQuestionIndexes(survey.questions);
        this.answerQuestions = survey.questions.flatMap((question, index) => [ 'select', 'selectMultiple' ].includes(question.type) ?
          [ { index, title: this.submissionsService.questionTitle(question, index), choices: choiceOptions(question) } ] : []);
        this.setSurveyAnswers(this.surveyAnswers);
        this.submissions.filter = this.submissions.filter || ' ';
        this.setActiveFilters();
      },
      () => {
        this.surveyRequest = undefined;
        this.surveyView = 'responses';
        this.planetMessageService.showAlert($localize`There was a problem loading the survey.`);
      }
    );
  }

  ngAfterViewChecked() {
    if (this.sort && this.paginator && !this.submissions.paginator && !this.submissions.sort) {
      this.submissions.paginator = this.paginator;
      this.submissions.sort = this.sort;
    }
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  setMode() {
    this.mode = this.route.snapshot.data.mySurveys === true ?
      'survey' :
      this.parentId ?
        'review' :
        'grade';
  }

  submissionQuery() {
    if (this.surveyId) {
      this.filter.type = 'survey';
      // A team sees answers to its own survey only, never another team's copy of it
      return this.routeTeamId ?
        { query: findDocuments({ 'parent._id': this.surveyId, type: 'survey', status: 'complete' }, surveyResultFields) } :
        { surveyId: this.surveyId, type: 'survey' as const, fields: surveyResultFields };
    }
    if (this.courseId) {
      const escapedCourseId = this.courseId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { query: findDocuments({ parentId: { $regex: `@${escapedCourseId}$` } }) };
    }
    switch (this.mode) {
      case 'survey':
        return { query: findDocuments({
          'user.name': this.userService.get().name,
          $or: [
            { type: 'survey' },
            { type: 'exam', status: { $ne: 'pending' } }
          ]
        }) };
      case 'review':
        return { query: findDocuments({
          'user.name': this.userService.get().name,
          parentId: this.parentId,
          status: { $ne: 'pending' }
        }) };
      default:
        return { query: undefined };
    }
  }

  setupTable() {
    this.submissions.filterPredicate = composeFilterFunctions([
      this.surveyId ? filterSpecificFieldsByWord([ 'submittedBy' ]) : filterSpecificFieldsHybrid([ 'parent.name' ], [ 'submittedBy' ]),
      filterDropdowns(this.filter),
      this.filterSurveyRound
    ]);
    this.submissions.sortingDataAccessor = (item: any, property) => {
      switch (property) {
        case 'name': return item.parent.name.trim().toLowerCase();
        case 'courseTitle': return (item.courseTitle || '').trim().toLowerCase();
        case 'user': return item.submittedBy.toLowerCase();
        case 'team': return this.teamName(item).toLowerCase();
        default: return typeof item[property] === 'string' ? item[property].toLowerCase() : item[property];
      }
    };
  }

  applyFilter(filterValue: string) {
    this.searchValue = filterValue;
    this.submissions.filter = filterValue || this.dropdownsFill();
  }

  onFilterChange(filterValue: string, field: string) {
    if (field === 'type') {
      this.filter.status = this.defaultStatus(filterValue);
    }
    this.filter[field] = filterValue === 'All' ? '' : filterValue;
    // Force filter to update by setting it to a space if empty
    this.submissions.filter = this.submissions.filter || ' ';
    this.displayedColumns = this.surveyId ?
      surveyResultsColumns.filter(column => column !== 'team' || !this.routeTeamId) :
      columnsByFilterAndMode[this.filter.type][this.mode] || this.displayedColumns;
    this.setActiveFilters();
    this.submissions.paginator = undefined;
    this.submissions.sort = undefined;
  }

  resetFilter() {
    this.setSurveyAnswers([]);
    this.setSurveyFilter({ from: null, to: null, teamId: '' });
    this.applyFilter('');
    this.onFilterChange(this.defaultType, 'type');
  }

  setSurveyFilter(change: Partial<SubmissionsComponent['surveyFilter']>) {
    this.surveyFilter = { ...this.surveyFilter, ...change };
    this.submissions.filter = this.submissions.filter || ' ';
    this.setActiveFilters();
    if (this.surveyId) {
      this.router.navigate([], { relativeTo: this.route, queryParams: this.surveyQueryParams(), replaceUrl: true });
    }
  }

  private surveyQueryParams() {
    const { from, to, teamId } = this.surveyFilter;
    return {
      from: from ? formatDate(from) : null,
      to: to ? formatDate(to) : null,
      team: teamId || null,
      answer: this.surveyAnswers.flatMap(({ question, choiceIds }) => choiceIds.map(choiceId => `${question + 1}:${choiceId}`))
    };
  }

  // What the analysis is saved under: the results page's filter, search included, as a query string.
  // A team's page counts only its own responses, so it gets its own key apart from the manager's page.
  get analysisFilter() {
    const { answer, ...params } = this.surveyQueryParams();
    const query = new URLSearchParams();
    const entries = { scope: this.routeTeamId ? 'team' : null, ...params, search: this.searchValue || null };
    Object.entries(entries).filter(([ , value ]) => value).forEach(([ key, value ]) => query.set(key, value));
    answer.forEach(value => query.append('answer', value));
    return query.toString();
  }

  setAnswerFilter(question: number, choiceIds: string[]) {
    const answers = this.surveyAnswers.filter(answer => answer.question !== question);
    this.setSurveyAnswers([ ...answers, ...(choiceIds.length ? [ { question, choiceIds } ] : []) ].sort((a, b) => a.question - b.question));
    this.setSurveyFilter({});
  }

  filterAnswer({ question, choiceId }: AnswerPick) {
    this.setAnswerFilter(question, [ choiceId ]);
  }

  private setSurveyAnswers(answers: AnswerFilter[]) {
    this.surveyAnswers = this.survey ? answers
      .map(answer => ({ ...answer, choiceIds: this.pickedChoices(answer).map(({ id }) => id) }))
      .filter(answer => answer.choiceIds.length) : answers;
    this.answerMatchers = this.survey ? this.surveyAnswers.map(answer => {
      const pick = choicePicker(this.survey.questions[answer.question]);
      const labels = new Set(this.pickedChoices(answer).map(choice => choice.text));
      return submission => pick(submission.answers?.[answer.question]).some(label => labels.has(label));
    }) : [];
  }

  private pickedChoices({ question, choiceIds }: AnswerFilter) {
    const choices = this.answerQuestions.find(({ index }) => index === question)?.choices ?? [];
    return choices.filter(choice => choiceIds.includes(choice.id));
  }

  byName = (a: { value: string }, b: { value: string }) => a.value.localeCompare(b.value);

  teamName(submission) {
    return this.teamNames.get(submissionTeamId(submission)) ?? '';
  }

  private filterSurveyRound = (submission) => {
    const { from, to, teamId } = this.surveyFilter;
    return (!from || submission.lastUpdateTime >= startOfDay(from).getTime()) &&
      (!to || submission.lastUpdateTime <= endOfDay(to).getTime()) &&
      (!teamId || submissionTeamId(submission) === teamId) &&
      this.answerMatchers.every(matches => matches(submission));
  };

  private loadTeamNames(submissions: any[]) {
    this.teamNames = new Map(submissions.filter(sub => sub.team?.name).map(sub => [ sub.team._id, sub.team.name ]));
    this.setActiveFilters();
    const unnamed = [ ...new Set(submissions.map(submissionTeamId).filter(id => id && !this.teamNames.has(id))) ];
    if (unnamed.length === 0) {
      return;
    }
    this.couchService.findAll('teams', findDocuments({ _id: { $in: unnamed } }, [ '_id', 'name' ])).subscribe((teams: any[]) => {
      const found = new Map(teams.map(team => [ team._id, team.name ]));
      const looked = unnamed.map(id => [ id, found.get(id) ?? $localize`Unknown team` ] as [ string, string ]);
      this.teamNames = new Map([ ...this.teamNames, ...looked ]);
      this.setActiveFilters();
    });
  }

  dropdownsFill() {
    return dropdownsFill(this.filter);
  }

  private defaultStatus(type: string) {
    return type === 'exam' && this.mode === 'grade' ? 'requires grading' : '';
  }

  private setActiveFilters() {
    const status = this.filter.status !== this.defaultStatus(this.filter.type) &&
      (this.statusOptions.find(option => option.value === this.filter.status)?.text ?? $localize`All statuses`);
    this.activeFilters = [
      ...(this.filter.type !== this.defaultType ? [ {
        label: this.filter.type === 'survey' ? $localize`Surveys` : $localize`Tests`,
        clear: () => this.onFilterChange(this.defaultType, 'type')
      } ] : []),
      ...(status ? [ { label: status, clear: () => this.onFilterChange(this.defaultStatus(this.filter.type), 'status') } ] : []),
      ...(this.surveyFilter.from || this.surveyFilter.to ? [ {
        label: [ this.surveyFilter.from, this.surveyFilter.to ].map(date => date?.toLocaleDateString() ?? '…').join(' – '),
        clear: () => this.setSurveyFilter({ from: null, to: null })
      } ] : []),
      ...(this.surveyFilter.teamId ? [ {
        label: this.teamNames.get(this.surveyFilter.teamId) ?? $localize`Team`,
        clear: () => this.setSurveyFilter({ teamId: '' })
      } ] : []),
      ...this.surveyAnswers.map(answer => {
        const answers = this.pickedChoices(answer).map(({ text }) => text).join(', ');
        return {
          label: $localize`Q${answer.question + 1}:number:: ${answers}:answers:`,
          clear: () => this.setAnswerFilter(answer.question, [])
        };
      })
    ];
  }

  showSurveyView(view: SubmissionsComponent['surveyView']) {
    this.surveyView = view;
    if (view !== 'responses' && !this.surveyRequest) {
      this.loadSurvey();
    }
  }

  showAnalysisChart(index: number) {
    this.showSurveyView('charts');
    afterNextRender(() => this.surveyResults?.showQuestion(index), { injector: this.injector });
  }

  downloadCsv() {
    const { columns, rows } = this.submissionsService.surveyTable(this.survey, this.submissions.filteredData, this.teamNames);
    this.csvService.downloadTable({
      rows: this.dataView?.table.sortedRows() ?? rows,
      columns,
      title: `${$localize`Survey`} - ${this.survey.name} (${rows.length})`
    });
  }

  exportPdf() {
    const analysisRequest = this.userService.isBetaEnabled() ?
      this.surveyAnalysisService.get(this.surveyId, this.analysisFilter).pipe(catchError(() => of(undefined))) :
      of(undefined);
    analysisRequest.subscribe(saved => {
      const analysis = saved?.analysis && saved;
      const outdated = isOutdated(analysis, this.submissions.filteredData);
      const hasCharts = this.chartedQuestions.length > 0;
      this.dialogsFormService.openDialogsForm<SurveyPdfOptions>(
        $localize`Export PDF`,
        [
          { name: 'includeCharts', placeholder: $localize`Include Charts`, type: 'checkbox', disabled: !hasCharts },
          { name: 'includeResponses', placeholder: $localize`Include every response, one section each`, type: 'checkbox' },
          {
            name: 'includeAnalysis',
            placeholder: $localize`Include AI Analysis`,
            type: 'checkbox',
            planetBeta: true,
            disabled: !analysis,
            tooltip: !analysis ?
              $localize`Run the AI analysis of these responses in the Analysis tab first` :
              outdated && $localize`The responses have changed since this analysis ran`
          }
        ],
        this.fb.group({ includeCharts: hasCharts, includeResponses: false, includeAnalysis: !!analysis && !outdated }),
        {
          autoFocus: true,
          onSubmit: (options: SurveyPdfOptions, _form, dialogRef) => {
            dialogRef.close();
            const filterLabel = [
              ...this.activeFilters.map(filter => filter.label),
              ...(this.searchValue ? [ $localize`Search: ${this.searchValue}:search:` ] : [])
            ].join(' · ');
            this.submissionsService.exportSurveyPdf(
              this.survey, this.submissions.filteredData, options, filterLabel, this.teamNames, analysis
            );
          }
        }
      );
    });
  }

  goBack() {
    if (this.courseId) {
      this.backClick.emit();
      return;
    }
    this.router.navigate([ '../' ], { relativeTo: this.route.parent });
  }

  submissionAction(submission) {
    if (this.isDialog) {
      this.submissionClick.emit(submission);
      return;
    }
    if (submission.status !== 'pending' || this.mode === 'survey') {
      this.router.navigate([
        './exam',
        { submissionId: submission._id, questionNum: 1, status: submission.status, mode: this.surveyMode(this.mode, submission) }
      ], {
        relativeTo: this.route, queryParamsHandling: 'preserve',
        state: this.isSurveyResultsRoute ? { responseIds: this.shownResponses().map((row: any) => row._id) } : undefined
      });
    }
  }

  // filteredData stays in load order; the table's sort is applied on display
  private shownResponses() {
    const rows = this.submissions.filteredData.slice();
    return this.submissions.sort ? this.submissions.sortData(rows, this.submissions.sort) : rows;
  }

  surveyMode(listMode, submission) {
    if (listMode === 'survey') {
      return submission.type === 'exam' && submission.status !== 'pending' ? 'view' : 'take';
    }
    if (submission.type === 'survey') {
      return 'view';
    }
    return listMode;
  }

  isNumber(value) {
    return typeof value === 'number';
  }

  nameClick(event, user) {
    if (user.name) {
      event.stopPropagation();
    }
  }

  appendCourseInfo(submission, courses) {
    if (!submission.parentId || !submission.parentId.includes('@')) {
      return submission;
    }
    const [ examId, courseId ] = submission.parentId.split('@');
    const submissionCourse = courseId ? courses.find(course => course._id === courseId) : undefined;
    if (!submissionCourse) {
      return this.unresolvedCourseInfo(submission);
    }
    const stepNum = (submissionCourse.doc.steps || [])
      .findIndex(step => (step.exam && step.exam._id === examId) || (step.survey && step.survey._id === examId)) + 1;
    return {
      ...submission,
      courseTitle: submissionCourse.doc.courseTitle,
      stepNum,
      stepLabel: stepNum === 0 ? $localize`Step not available` : undefined
    };
  }

  private unresolvedCourseInfo(submission) {
    const isLocalSubmission = !submission.source || submission.source === this.stateService.configuration.code;
    return {
      ...submission,
      courseTitle: isLocalSubmission ? $localize`Course not available` : undefined,
      stepNum: 0,
      stepLabel: isLocalSubmission ? $localize`Step not available` : undefined
    };
  }

  getTeamTypeLabel(teamType: string): string {
    return teamType === 'enterprise' ? $localize`enterprise` : $localize`team`;
  }
}
