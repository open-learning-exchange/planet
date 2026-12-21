import { Component, OnInit, OnDestroy, ViewChild } from '@angular/core';
import { FormControl, FormGroup, NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { Subject, forkJoin, of, combineLatest, race, interval, from } from 'rxjs';
import { takeWhile, debounce, catchError, finalize, switchMap } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatAutocompleteTrigger, MatAutocomplete, MatOption } from '@angular/material/autocomplete';
import { MatSelect } from '@angular/material/select';
import { MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';

import { CouchService } from '@shared/database/couchdb.service';
import { languages } from '@shared/language/languages';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { PlanetStepListService } from '@shared/forms/planet-step-list.component';
import { TagsService } from '@shared/forms/tags/tags.service';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { PlanetTagInputComponent } from '@shared/forms/tags/planet-tag-input.component';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { FileUploadComponent, AttachmentInputState, ExistingAttachment, PendingAttachment } from '@shared/forms/file-upload.component';
import {
  normalizeImage, NormalizedImage, UNPROCESSABLE_IMAGE_ERROR, withImageAttachment
} from '@shared/utils';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { coverUrl } from '@shared/ui/cover';

import { CustomValidators } from '../../validators/custom-validators';
import { ValidatorService } from '../../validators/validator.service';
import * as constants from '../courses.constants';
import { CoursesService } from '../courses.service';
import { stepNumberMap, stepOrderSignature } from '../courses.utils';
import { CoursesStepComponent } from './courses-step.component';

interface CourseFormModel {
  courseTitle: FormControl<string>;
  description: FormControl<string>;
  languageOfInstruction: FormControl<string>;
  gradeLevel: FormControl<string>;
  subjectLevel: FormControl<string>;
  createdDate: FormControl<DateValue>;
  creator: FormControl<string>;
  sourcePlanet: FormControl<string>;
  resideOn: FormControl<string>;
  updatedDate: FormControl<DateValue>;
}

type DateValue = number | string | CouchService['datePlaceholder'];

@Component({
  templateUrl: 'courses-add.component.html',
  styleUrls: ['./courses-add.scss'],
  imports: [
    MatToolbar, MatIconButton, MatIcon, ReactiveFormsModule, MatFormField,
    MatLabel, MatInput, MatError, FormErrorMessagesComponent, PlanetMarkdownTextboxComponent,
    MatAutocompleteTrigger, MatAutocomplete, MatOption, MatSelect, PlanetTagInputComponent,
    CoursesStepComponent, MatButton, FileUploadComponent,
    MatAccordion, MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, TruncateTextPipe
  ]
})
export class CoursesAddComponent implements OnInit, OnDestroy {

  readonly dbName = 'courses';
  private onDestroy$ = new Subject<void>();
  private isDestroyed = false;
  private isSaved = false;
  private stepsChange$ = new Subject<any[]>();
  private initialState = '';
  private stepOriginSignature: string | null = null;
  #steps = [];
  existingCoverAttachments: ExistingAttachment[] = [];
  private coverState: AttachmentInputState = { retained: [], removed: [], added: [] };
  private coverCheck?: { file: File, usedNames: string[], image: Promise<NormalizedImage | null> };
  savedCourse: any = null;
  draftExists: boolean;
  deleteDialog: MatDialogRef<DialogsPromptComponent> | null = null;
  courseForm: FormGroup<CourseFormModel>;
  documentInfo = { _rev: undefined, _id: undefined };
  courseId = this.route.snapshot.paramMap.get('id') || undefined;
  pageType: string | null = null;
  isFormExpanded = true;
  submitAttempted = false;
  newCourseLabel = $localize`New Course`;
  tags = this.fb.control<string[]>([]);
  gradeLevels = constants.gradeLevels;
  subjectLevels = constants.subjectLevels;
  images: any[] = [];
  languageNames = languages.map(list => list.name);
  @ViewChild(CoursesStepComponent) coursesStepComponent: CoursesStepComponent;
  @ViewChild(FileUploadComponent) coverUploadComponent?: FileUploadComponent;
  get steps() {
    return this.#steps;
  }
  set steps(value: any[]) {
    // Steps saved before passingRequired existed lack it, and the step form would write it back on open as a draft
    this.#steps = value.map(step => ({
      ...step,
      description: step.description?.text ?? step.description ?? '',
      images: [ ...(step.description?.images ?? []), ...(step.images || []) ],
      passingRequired: !!step.passingRequired
    }));
    this.coursesService.course = {
      form: this.courseForm.value,
      steps: this.#steps,
      stepOriginSignature: this.stepOriginSignature
    };
    this.stepsChange$.next(value);
  }

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private fb: NonNullableFormBuilder,
    private couchService: CouchService,
    private validatorService: ValidatorService,
    private planetMessageService: PlanetMessageService,
    private coursesService: CoursesService,
    private userService: UserService,
    private stateService: StateService,
    private planetStepListService: PlanetStepListService,
    private tagsService: TagsService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.createForm();
    this.onFormChanges();
  }

  ngOnInit() {
    const continued = this.route.snapshot.params.continue === 'true' && Object.keys(this.coursesService.course).length;
    const continuedCourse = continued ? { ...this.coursesService.course } : null;
    const continuedCoverState = continuedCourse?.coverState;
    const draft = this.coursesService.getDraft(this.courseId);
    const saved$ = this.courseId ?
      this.couchService.get('courses/' + this.courseId).pipe(catchError((err) => of(err.error))) :
      of({ error: 'not_found' });
    forkJoin([
      saved$,
      this.stateService.getCouchState('tags', 'local')
    ]).subscribe(([ saved, tags ]: [ any, any[] ]) => {
      if (saved.error !== 'not_found') {
        this.setDocumentInfo(saved);
        this.savedCourse = saved;
        if (!continuedCoverState) {
          this.setExistingCover(saved);
        }
        this.pageType = 'Edit';
        this.isFormExpanded = !(saved.steps && saved.steps.length > 0);
      } else {
        this.pageType = 'Add';
        this.savedCourse = null;
        this.isFormExpanded = true;
      }
      this.draftExists = draft !== undefined;
      const doc = draft === undefined ? saved : draft;
      const initialSteps = this.pageType === 'Edit' && draft === undefined ?
        this.tagStepOrigins(saved.steps) :
        doc.steps;
      this.stepOriginSignature = this.pageType !== 'Edit' ?
        null :
        draft === undefined ?
          stepOrderSignature(saved.steps) :
          (typeof draft.stepOriginSignature === 'string' ? draft.stepOriginSignature : null);
      this.setInitialTags(tags, this.documentInfo, draft);
      this.setFormAndSteps({ form: doc, steps: initialSteps, tags: doc.tags, initialTags: this.coursesService.course.initialTags });
      this.setInitialState();
      if (continued) {
        // Baseline is the stored course or draft, so an unchanged return writes no draft
        this.stepOriginSignature = typeof continuedCourse.stepOriginSignature === 'string' ?
          continuedCourse.stepOriginSignature :
          null;
        this.setFormAndSteps(continuedCourse);
        this.existingCoverAttachments = continuedCoverState.retained;
        this.coverUploadComponent.addFiles(continuedCoverState.added.map(({ file }) => file));
      }
    });
    const returnRoute = this.router.createUrlTree([ '.', { continue: true } ], { relativeTo: this.route });
    this.coursesService.returnUrl = this.router.serializeUrl(returnRoute);
    if (!continued) {
      this.coursesService.course = { courseId: this.courseId, form: this.courseForm.value, steps: this.steps };
    }
    this.coursesService.stepIndex = undefined;
  }

  ngOnDestroy() {
    if (this.coursesService.stepIndex === undefined) {
      this.coursesService.reset();
    }
    this.isDestroyed = true;
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  setInitialState() {
    this.initialState = JSON.stringify({
      form: this.courseForm.value,
      steps: this.stripStepOrigins(this.steps),
      tags: this.tags.value
    });
  }

  private tagStepOrigins(steps: any[] = []) {
    return steps.map((step, index) => ({ ...step, originStepNum: index + 1 }));
  }

  private stripStepOrigins(steps: any[] = []) {
    return steps.map(step => {
      const copy = { ...step };
      delete copy.originStepNum;
      return copy;
    });
  }

  createForm() {
    const configuration = this.stateService.configuration;
    this.courseForm = this.fb.group<CourseFormModel>({
      courseTitle: this.fb.control('', {
        validators: CustomValidators.required,
        asyncValidators: ac => this.validatorService.isUnique$(
          this.dbName, 'courseTitle', ac, { selectors: { _id: { $ne: this.documentInfo._id || '' } } }
        )
      }),
      description: this.fb.control('', { validators: CustomValidators.requiredMarkdown }),
      languageOfInstruction: this.fb.control(''),
      gradeLevel: this.fb.control(''),
      subjectLevel: this.fb.control(''),
      createdDate: this.fb.control<DateValue>(this.couchService.datePlaceholder),
      creator: this.fb.control(this.userService.get().name + '@' + configuration.code),
      sourcePlanet: this.fb.control(configuration.code),
      resideOn: this.fb.control(configuration.code),
      updatedDate: this.fb.control<DateValue>(this.couchService.datePlaceholder)
    });
  }

  setDocumentInfo(doc) {
    this.documentInfo = { _id: doc._id, _rev: doc._rev };
    this.courseForm.controls.courseTitle.updateValueAndValidity();
  }

  setFormAndSteps(course: any) {
    this.courseForm.patchValue(course.form);
    this.images = course.form.images || [];
    this.steps = course.steps || [];
    this.tags.setValue(course.tags || (course.initialTags || []).map((tag: any) => tag._id));
  }

  setInitialTags(tags, documentInfo, draft?) {
    if (this.isDestroyed) {
      return;
    }
    const courseTags = documentInfo._id ? this.tagsService.attachTagsToDocs(this.dbName, [ documentInfo ], tags)[0].tags : [];
    this.coursesService.course = { initialTags: courseTags || [] };
    this.tags.setValue(draft === undefined ? this.coursesService.course.initialTags.map((tag: any) => tag._id) : draft.tags);
  }

  onFormChanges() {
    combineLatest([
      this.courseForm.valueChanges,
      this.stepsChange$,
      this.tags.valueChanges
    ]).pipe(
      debounce(() => race(interval(200), this.onDestroy$)),
      takeWhile(() => this.isDestroyed === false, true)
    ).subscribe(([ value, steps, tags ]) => {
      if (this.isSaved) {
        return;
      }
      const course = this.convertMarkdownImagesText({ ...value, images: this.images }, steps);
      this.coursesService.course = { form: course, steps: course.steps, tags, stepOriginSignature: this.stepOriginSignature };
      const currentState = JSON.stringify({
        form: this.courseForm.value,
        steps: this.stripStepOrigins(this.steps),
        tags: this.tags.value
      });
      if (currentState !== this.initialState) {
        this.coursesService.saveDraft({
          ...course,
          tags: this.tags.value,
          initialTags: this.coursesService.course.initialTags,
          ...(this.stepOriginSignature !== null ? { stepOriginSignature: this.stepOriginSignature } : {})
        }, this.courseId);
        this.draftExists = true;
        this.setInitialState();
      }
    });
  }

  onCoverStateChange(state: AttachmentInputState) {
    this.setCoverState(state);
    if (state.added[0]) {
      void this.validateAddedCover(state.added[0]);
    }
  }

  private async validateAddedCover(addedCover: PendingAttachment): Promise<void> {
    const usedNames = Object.keys(this.savedCourse?._attachments || {});
    if (!await this.normalizedCover(addedCover.file, usedNames)) {
      this.rejectAddedCover(addedCover);
    }
  }

  private normalizedCover(file: File, usedNames: string[]): Promise<NormalizedImage | null> {
    const checked = this.coverCheck;
    if (checked?.file === file && checked.usedNames.length === usedNames.length &&
        checked.usedNames.every((name, index) => name === usedNames[index])) {
      return checked.image;
    }
    const image = normalizeImage(file, { usedNames });
    this.coverCheck = { file, usedNames: [ ...usedNames ], image };
    return image;
  }

  private rejectAddedCover(addedCover: PendingAttachment): boolean {
    if (this.isDestroyed || this.coverState.added[0] !== addedCover) {
      return false;
    }
    const uploadIndex = this.coverUploadComponent?.added.indexOf(addedCover) ?? -1;
    if (uploadIndex >= 0) {
      this.coverUploadComponent.removeAdded(uploadIndex);
    }
    this.setCoverState({ ...this.coverState, added: [] });
    this.planetMessageService.showAlert($localize`Cover image could not be processed. Please choose a JPEG or PNG image.`);
    return true;
  }

  setCoverState(state: AttachmentInputState) {
    if (this.coverCheck?.file !== state.added[0]?.file) {
      this.coverCheck = undefined;
    }
    this.coverState = state;
    this.coursesService.course = { coverState: state };
  }

  setExistingCover(course: any) {
    const fileName = course.coverFileName;
    const attachment = course._attachments?.[fileName];
    this.existingCoverAttachments = fileName && attachment ? [ {
      name: fileName,
      contentType: attachment.content_type,
      url: coverUrl(this.dbName, course)
    } ] : [];
    // Seed cover state directly so a save can't drop the cover if it fires before the upload child emits.
    this.setCoverState({ retained: [ ...this.existingCoverAttachments ], removed: [], added: [] });
  }

  updateCourse(courseInfo: FormGroup<CourseFormModel>['value']) {
    if (courseInfo.createdDate.constructor === Object) {
      courseInfo.createdDate = this.couchService.datePlaceholder;
    }
    const stepMap = this.stepOriginSignature !== null && this.stepOriginSignature === stepOrderSignature(this.savedCourse?.steps) ?
      stepNumberMap(this.steps) :
      null;
    const oldStepCount = this.savedCourse?.steps?.length || 0;
    const newCourse: any = {
      ...this.convertMarkdownImagesText({ ...courseInfo, images: this.images }, this.stripStepOrigins(this.steps)),
      ...this.documentInfo,
      coverFileName: this.savedCourse?.coverFileName,
      _attachments: this.savedCourse?._attachments
    };
    const addedCover = this.coverState?.added[0];
    this.dialogsLoadingService.start();
    from(withImageAttachment(newCourse, 'coverFileName', this.coverState, (file, usedNames) => this.normalizedCover(file, usedNames))).pipe(
      switchMap(course => this.saveCourseDocument(course, stepMap, oldStepCount)),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(() => {
      const message = (this.pageType === 'Edit' ? $localize`Edited course: ` : $localize`Added course: `) + courseInfo.courseTitle;
      this.courseChangeComplete(message);
    }, (err) => {
      if (err?.message === UNPROCESSABLE_IMAGE_ERROR && addedCover && this.rejectAddedCover(addedCover)) {
        return;
      }
      this.planetMessageService.showAlert($localize`There was an error saving this course`);
    });
  }

  private saveCourseDocument(course: any, stepMap: Map<number, number> | null = null, oldStepCount = 0) {
    return this.couchService.updateDocument(
      this.dbName, { ...course, updatedDate: this.couchService.datePlaceholder }
    ).pipe(switchMap((res: any) =>
      forkJoin([
        of(res),
        this.couchService.bulkDocs(
          'tags',
          this.tagsService.tagBulkDocs(res.id, this.dbName, this.tags.value, this.coursesService.course.initialTags)
        ),
        stepMap ? this.coursesService.remapCourseProgress(res.id, stepMap, oldStepCount) : of([])
      ])
    )
    );
  }

  onSubmit() {
    // Leaving waits for a session check, so the form stays clickable after a create lands
    if (this.isSaved) {
      return;
    }
    if (!this.courseForm.valid) {
      this.submitAttempted = true;
      this.isFormExpanded = true;
      return;
    }
    this.updateCourse(this.courseForm.getRawValue());
  }

  courseChangeComplete(message: string) {
    this.coursesService.deleteDraft(this.courseId);
    this.isSaved = true;
    this.planetMessageService.showMessage(message);
    this.navigateBack();
  }

  addStep() {
    this.steps.push({
      stepTitle: '',
      description: '',
      resources: [],
      images: []
    });
    this.planetStepListService.addStep(this.steps.length - 1);
  }

  openCourseDetails() {
    this.isFormExpanded = true;
    this.coursesStepComponent?.toList();
  }

  onStepEditorOpenChange(isOpen: boolean) {
    if (isOpen) {
      this.isFormExpanded = false;
    }
  }

  cancel() {
    this.navigateBack();
  }

  deleteDraft() {
    if (!this.draftExists) {
      return;
    }
    this.deleteDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: of(true),
          onNext: () => {
            this.executeDeleteDraft();
            this.deleteDialog?.close();
          }
        },
        changeType: 'delete',
        type: 'courseDraft',
        displayName: this.courseForm.value.courseTitle
      }
    });
    this.deleteDialog.afterClosed().subscribe(() => {
      this.deleteDialog = null;
    });
  }

  private executeDeleteDraft() {
    this.coverUploadComponent?.clear();
    if (this.savedCourse) {
      this.stepOriginSignature = stepOrderSignature(this.savedCourse.steps);
      this.setFormAndSteps({
        form: this.savedCourse,
        steps: this.tagStepOrigins(this.savedCourse.steps || []),
        tags: this.savedCourse.tags || []
      });
      this.setExistingCover(this.savedCourse);
    } else {
      this.stepOriginSignature = null;
      this.setFormAndSteps({
        form: { courseTitle: '', description: '', languageOfInstruction: '', gradeLevel: '', subjectLevel: '' },
        steps: [],
        tags: []
      });
      this.existingCoverAttachments = [];
      this.setCoverState({ retained: [], removed: [], added: [] });
    }
    this.coursesStepComponent.toList();
    this.setInitialState();
    this.coursesService.deleteDraft(this.courseId);
    this.courseForm.markAsPristine();
    this.draftExists = false;
    this.planetMessageService.showMessage($localize`:@@draftDiscardedMessage:Draft discarded`);
  }

  navigateBack() {
    const relativeRoute = (urlArray: string[]) => {
      const lastIndex = urlArray.length - 1;
      const endConditions = [ 'update', 'add' ];
      // Strip matrix params (e.g. ";continue=true" set when returning from the exam/survey builder)
      const segment = urlArray[lastIndex].split(';')[0];
      return `../${
        (lastIndex === 1 || endConditions.indexOf(segment) > -1) ? '' : relativeRoute(urlArray.slice(0, lastIndex))
      }`;
    };
    this.router.navigate([ relativeRoute(this.router.url.split('/')) ], { relativeTo: this.route });
  }

  removeStep(pos) {
    this.steps.splice(pos, 1);
  }

  convertMarkdownImagesText(course, steps) {
    return { ...this.coursesService.storeMarkdownImages({ ...course, steps }) };
  }

}
