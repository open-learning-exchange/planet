import { Component, OnInit, HostListener } from '@angular/core';
import {
  AbstractControl,
  AsyncValidatorFn,
  FormArray,
  FormControl,
  FormGroup,
  NonNullableFormBuilder,
  Validators,
  FormsModule,
  ReactiveFormsModule
} from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { Router, ActivatedRoute } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { forkJoin, Observable, of } from 'rxjs';
import { finalize, map, switchMap } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { NgClass } from '@angular/common';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatListItemTitle, MatListItemLine } from '@angular/material/list';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import {
  PlanetStepListService, PlanetStepListComponent, PlanetStepListItemComponent, PlanetStepListFormDirective
} from '@shared/forms/planet-step-list.component';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { MarkdownImagesService } from '@shared/markdown/markdown-images.service';
import { dedupeObjectArray } from '@shared/utils';
import { findDocuments } from '@shared/database/mango-queries';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { ImageInfo, PlanetMarkdownTextboxComponent, ValueWithImages } from '@shared/markdown/planet-markdown-textbox.component';

import { ValidatorService } from '../validators/validator.service';
import { CoursesService } from '../courses/courses.service';
import { CustomValidators } from '../validators/custom-validators';
import { ExamsService, QuestionFormGroup, markdownText } from './exams.service';
import { ExamsPreviewComponent } from './exams-preview.component';
import { SubmissionsService } from './../submissions/submissions.service';
import { ExamsQuestionComponent } from './exams-question.component';
import { questionLabel } from './exams.utils';

interface ExamFormControls {
  name: FormControl<string>;
  description: FormControl<string | ValueWithImages>;
  passingPercentage: FormControl<number>;
  questions: FormArray<QuestionFormGroup>;
  type: FormControl<'courses' | 'surveys'>;
  teamShareAllowed: FormControl<boolean>;
}

interface ExamInfo {
  name: string;
  description: string;
  passingPercentage: number;
  questions: Array<{ marks: number }>;
  type: 'courses' | 'surveys';
  teamShareAllowed: boolean;
  teamId?: string | null;
  sourceSurveyId?: string;
  images?: ImageInfo[];
  _id?: string;
  _rev?: string;
}

@Component({
  templateUrl: 'exams-add.component.html',
  styleUrls: ['exams-add.scss'],
  imports: [
    MatToolbar,
    MatIconAnchor,
    MatIcon,
    FormsModule,
    ReactiveFormsModule,
    NgClass,
    MatButton,
    MatMenuTrigger,
    MatCheckbox,
    MatMenu,
    MatMenuItem,
    MatAccordion,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    FormErrorMessagesComponent,
    PlanetMarkdownTextboxComponent,
    PlanetStepListComponent,
    PlanetStepListItemComponent,
    MatListItemTitle,
    MatListItemLine,
    PlanetStepListFormDirective,
    ExamsQuestionComponent
  ],
  providers: [ { provide: ErrorStateMatcher, useExisting: ExamsAddComponent } ]
})
export class ExamsAddComponent implements OnInit, CanComponentDeactivate, ErrorStateMatcher {
  readonly dbName = 'exams';
  hasUnsavedChanges = false;
  private initialFormState = '';
  examForm!: FormGroup<ExamFormControls>;
  storedFields: Record<string, any> = {};
  pageType: 'Add' | 'Update' | 'Copy' = 'Add';
  courseName = '';
  examType: 'exam' | 'survey';
  teamId = this.route.parent?.snapshot.paramMap.get('teamId') || null;
  readonly imageGroup: 'community' | { [db: string]: string } = this.teamId ? { teams: this.teamId } : 'community';
  images: ImageInfo[] = [];
  successMessage: string;
  steps = [];
  showFormError = false;
  checkedQuestions = 0;
  showPreviewError = false;
  isCourseContent = this.router.url.match(/courses/);
  returnUrl = this.coursesService.returnUrl || 'courses';
  activeQuestionIndex = -1;
  isManagerRoute = this.router.url.startsWith('/manager/surveys');
  isQuestionsActive = false;
  #question!: QuestionFormGroup;
  get question(): QuestionFormGroup {
    return this.#question;
  }
  set question(newQuestion: QuestionFormGroup) {
    const question = this.questions.at(this.activeQuestionIndex);
    const body = newQuestion.controls.body.value;
    if (typeof body !== 'string') {
      this.images = dedupeObjectArray([ ...this.images, ...body.images ], [ 'resourceId' ]);
    }
    this.examsService.updateQuestion(question, newQuestion);
    this.#question = newQuestion;
    this.examForm.controls.questions.updateValueAndValidity();
  }
  get questions(): FormArray<QuestionFormGroup> {
    return this.examForm.controls.questions;
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private fb: NonNullableFormBuilder,
    private couchService: CouchService,
    private validatorService: ValidatorService,
    private planetMessageService: PlanetMessageService,
    private coursesService: CoursesService,
    private examsService: ExamsService,
    private planetStepListService: PlanetStepListService,
    private dialog: MatDialog,
    private submissionsService: SubmissionsService,
    private markdownRenderer: MarkdownRenderService,
    private markdownImagesService: MarkdownImagesService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    const typeParam = this.route.snapshot.paramMap.get('type');
    this.examType = typeParam === 'exam' || typeParam === 'survey' ? typeParam : 'exam';
    this.successMessage = this.examType === 'survey' ? $localize`New survey added` : $localize`New test added`;
    this.createForm();
  }

  createForm() {
    const examRecordType: 'courses' | 'surveys' = this.examType === 'exam' ? 'courses' : 'surveys';
    const nameControlOptions = this.isCourseContent ? undefined : {
      validators: [ CustomValidators.required ],
      asyncValidators: [ this.nameValidator() ]
    };
    this.examForm = this.fb.group<ExamFormControls>({
      name: this.fb.control('', nameControlOptions),
      description: this.fb.control<string | ValueWithImages>(''),
      passingPercentage: this.fb.control(100, { validators: [ CustomValidators.positiveNumberValidator, Validators.max(100) ] }),
      questions: this.fb.array<QuestionFormGroup>([]),
      type: this.fb.control<'courses' | 'surveys'>(examRecordType),
      teamShareAllowed: this.fb.control(false)
    });
  }

  ngOnInit() {
    this.initialFormState = JSON.stringify(this.examForm.getRawValue());
    this.examForm.valueChanges.subscribe(() => {
      this.hasUnsavedChanges = JSON.stringify(this.examForm.getRawValue()) !== this.initialFormState;
    });
    this.courseName = this.coursesService.course.form ? this.coursesService.course.form.courseTitle : '';
    if (this.route.snapshot.url[0].path !== 'update') {
      return;
    }
    this.successMessage = this.examType === 'survey' ? $localize`Survey updated successfully` : $localize`Test updated successfully`;
    forkJoin([
      this.couchService.get(this.dbName + '/' + this.route.snapshot.paramMap.get('id')),
      this.examType === 'survey' ?
        this.submissionsService.getSubmissions(findDocuments({ 'parent._id': this.route.snapshot.paramMap.get('id') })) :
        of([])
    ]).subscribe(([ exam, submissions ]) => {
      this.pageType = 'Update';
      this.storedFields = exam;
      this.examForm.controls.name.setAsyncValidators(this.nameValidator(exam.name));
      this.examForm.patchValue(exam);
      this.images = exam.images || [];
      this.initializeQuestions(exam.questions);
      if (submissions.length > 0) {
        this.pageType = 'Copy';
        this.storedFields = exam.teamId ? { teamId: exam.teamId } : {};
        this.examForm.patchValue({ name: `${this.examForm.controls.name.value} - COPY` });
        this.examForm.controls.name.setAsyncValidators(this.nameValidator());
      }
      this.initialFormState = JSON.stringify(this.examForm.getRawValue());
      this.hasUnsavedChanges = false;
    }, error => console.log(error));
  }

  onSubmit(reRoute = false) {
    if (this.examForm.valid) {
      const formValue = this.examForm.getRawValue();
      const serializedExam = this.serializeExamData(formValue);
      const examInfo: ExamInfo = { ...this.storedFields, ...serializedExam, ...(this.teamId ? { teamId: this.teamId } : {}) };
      // The source survey's results read an adopted copy's answers by question position, so new questions make it its own survey.
      const positions = questions => JSON.stringify(questions.map(({ scaleLabels, ...question }) => question));
      if (positions(formValue.questions) !== positions(JSON.parse(this.initialFormState).questions)) {
        delete examInfo.sourceSurveyId;
      }
      this.showFormError = false;
      this.addExam(examInfo, reRoute);
    } else {
      if (this.examForm.controls.name.invalid) {
        this.isQuestionsActive = false;
      }
      this.showErrorMessage();
    }
  }

  private serializeExamData(formValue: any): ExamInfo {
    const description = markdownText(formValue.description);
    const questions = formValue.questions.map(({ scaleLabels, ...question }) => {
      const labels = scaleLabels.slice(0, question.scaleMax).map(label => label.trim());
      const hasLabels = question.type === 'ratingScale' && labels.some(label => label);
      return { ...question, body: markdownText(question.body), ...(hasLabels ? { scaleLabels: labels } : {}) };
    });
    const images = this.markdownImagesService.createImagesArray({ ...formValue, images: this.images }, description, 'description');
    return {
      ...formValue,
      description,
      questions,
      images: this.markdownImagesService.filterMissingImages([ description, ...questions.map(question => question.body) ], images)
    };
  }

  nameValidator(exception = ''): AsyncValidatorFn {
    return (ac: AbstractControl) => this.validatorService.isUnique$(
      this.dbName, 'name', ac, { exceptions: [ exception ], selectors: { type: this.examType } }
    );
  }

  // Question fields sit in their own form, and Save & Return doesn't submit, so a failed save is tracked here.
  isErrorState(control: AbstractControl | null) {
    const newQuestion = control?.root !== this.examForm && this.activeQuestionIndex >= this.checkedQuestions;
    return !!(control?.invalid && (control.dirty || (this.showFormError && !newQuestion)));
  }

  showErrorMessage() {
    this.showFormError = true;
    this.checkedQuestions = this.questions.length;
    this.examsService.checkValidFormComponent(this.examForm);
    this.stepClick(this.activeQuestionIndex);
  }

  addExam(examInfo: ExamInfo, reRoute: boolean) {
    const namePrefix = this.courseName || { exam: 'Exam', survey: 'Survey' }[this.examType];
    this.dialogsLoadingService.start();
    this.couchService.findAll(this.dbName,
      { selector: { type: this.examForm.controls.type.value, name: { $regex: namePrefix } } }
    ).pipe(switchMap((exams: Array<{ name: string }>) => {
      examInfo.name = examInfo.name || this.newExamName(exams, namePrefix);
      return this.examsService.createExamDocument(examInfo);
    }), switchMap((res) => {
      this.storedFields = res.doc;
      this.initialFormState = JSON.stringify(this.examForm.getRawValue());
      this.hasUnsavedChanges = false;
      return this.examType === 'exam' || this.isCourseContent ? this.appendToCourse(res.doc, this.examType) : of(true);
    }), finalize(() => this.dialogsLoadingService.stop())).subscribe((isPublished) => {
      if (reRoute) {
        this.goBack();
      }
      this.planetMessageService.showMessage(isPublished ? this.successMessage : this.unpublishedMessage());
    }, () => this.planetMessageService.showAlert(
      this.examType === 'survey' ? $localize`There was an error saving the survey` : $localize`There was an error saving the test`
    ));
  }

  appendToCourse(info: ExamInfo, type: 'exam' | 'survey'): Observable<boolean> {
    const courseExam = { ...info, totalMarks: type === 'exam' ? this.totalMarks(info) : undefined };
    this.coursesService.course.steps[this.coursesService.stepIndex][type] = courseExam;
    const courseId = this.coursesService.course.courseId;
    if (this.pageType !== 'Update' || !courseId) {
      return of(false);
    }
    // Pass checks and attempt lookups (by _rev) read this copy, so every in-place save rewrites it.
    // updatedDate is left alone so the course form doesn't see an edit and write a draft.
    return this.couchService.get(`courses/${courseId}`).pipe(switchMap((course: any) => {
      const index = (course.steps || []).findIndex(step => step[type]?._id === courseExam._id);
      if (index < 0) {
        return of(false);
      }
      const steps = course.steps.map((step, stepIndex) => stepIndex === index ? { ...step, [type]: courseExam } : step);
      return this.couchService.updateDocument('courses', this.coursesService.storeMarkdownImages({ ...course, steps }))
        .pipe(map(() => true));
    }));
  }

  private unpublishedMessage() {
    return this.examType === 'survey' ?
      $localize`Survey saved. Submit the course to publish it.` :
      $localize`Test saved. Submit the course to publish it.`;
  }

  totalMarks(examInfo: ExamInfo) {
    return examInfo.questions.reduce((total: number, question) => total + question.marks, 0);
  }

  stepClick(index: number) {
    this.activeQuestionIndex = index;
    this.isQuestionsActive = index > -1;
    if (index > -1) {
      this.question = this.questions.at(index);
    }
  }

  initializeQuestions(questions: Array<Record<string, unknown>>) {
    questions.forEach((question) => {
      this.questions.push(this.examsService.newQuestionForm(this.examType === 'exam', question));
    });
  }

  addQuestion(type: string) {
    this.questions.push(this.examsService.newQuestionForm(this.examType === 'exam', { type }));
    this.questions.updateValueAndValidity();
    this.planetStepListService.addStep(this.questions.length - 1);
    this.stepClick(this.questions.length - 1);
    this.showPreviewError = false;
  }

  removeQuestion(index: number) {
    this.questions.removeAt(index);
  }

  getQuestionLabel(body: string | ValueWithImages, index: number): string {
    return questionLabel(this.markdownRenderer, markdownText(body)) || $localize`Question ${index + 1}`;
  }

  goBack() {
    if (this.examType === 'survey' && !this.isCourseContent) {
      this.router.navigate([ this.pageType === 'Add' ? '../' : '../../' ], { relativeTo: this.route });
      return;
    }
    this.router.navigateByUrl(this.returnUrl);
  }

  newExamName(existingExams: Array<{ name: string }>, namePrefix: string, nameNumber = 0) {
    const tryNumber = nameNumber || existingExams.length;
    const name = `${namePrefix} - ${tryNumber + 1}`;
    if (existingExams.findIndex((exam) => exam.name === name) === -1) {
      return name;
    }
    return this.newExamName(existingExams, namePrefix, tryNumber + 1);
  }

  @HostListener('window:beforeunload', [ '$event' ])
  unloadNotification($event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      $event.returnValue = warningMsg;
    }
  }

  canDeactivate(): boolean {
    return !this.hasUnsavedChanges;
  }

  showPreviewDialog() {
    if (this.questions.length === 0) {
      this.showPreviewError = true;
      return;
    }
    if (!this.examForm.valid) {
      this.showErrorMessage();
      return;
    }
    const serializedExam = this.serializeExamData(this.examForm.getRawValue());
    this.dialog.open(ExamsPreviewComponent, {
      data: { exam: serializedExam, examType: this.examType },
      minWidth: '75vw'
    });
  }

}
