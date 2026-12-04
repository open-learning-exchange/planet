import { Component, DestroyRef, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { DecimalPipe, NgClass } from '@angular/common';
import { finalize } from 'rxjs/operators';

import { MaterialModule } from '@shared/material.module';
import { ChallengesAnnouncementComponent } from '@shared/challenges/challenges-announcement.component';
import { ChallengesProgressService, UserProgress } from '@shared/challenges/challenges-progress.service';
import {
  CHALLENGE_TASK_TYPES, ChallengeTask, ChallengeTaskType, ChallengesService, PlanetChallenge, REPEATABLE_TASK_TYPES, UNTARGETED_TASK_TYPES
} from '@shared/challenges/challenges.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { AttachmentInputState, ExistingAttachment, FileUploadComponent } from '@shared/forms/file-upload.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { TablesAddDialogComponent } from '@shared/tables/tables-add-dialog.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { UNPROCESSABLE_IMAGE_ERROR, formatDate } from '@shared/utils';
import { CustomValidators } from '../../validators/custom-validators';
import { CoursesService } from '../../courses/courses.service';
import { ResourcesPickerDialogComponent } from '../../resources/resources-picker-dialog.component';
import { ChallengesManagerService } from './challenges-manager.service';
import { CHALLENGE_RECIPES, ChallengeRecipe } from './challenges-recipes.constants';

const TASK_TYPES: Record<ChallengeTaskType, { label: string, icon: string }> = {
  course_join: { label: $localize`Join a course`, icon: 'school' },
  course_complete: { label: $localize`Finish a course`, icon: 'assignment_turned_in' },
  course_step: { label: $localize`Pass course steps`, icon: 'trending_up' },
  exam_pass: { label: $localize`Pass a test`, icon: 'done_all' },
  survey_complete: { label: $localize`Complete a survey`, icon: 'assignment' },
  voice_post: { label: $localize`Share voices`, icon: 'record_voice_over' },
  voice_reply: { label: $localize`Reply to voices`, icon: 'forum' },
  login: { label: $localize`Visit Planet`, icon: 'event_available' },
  resource_open: { label: $localize`Open resources`, icon: 'library_books' },
  rating: { label: $localize`Rate courses or resources`, icon: 'star' },
  team_join: { label: $localize`Join a team`, icon: 'group_add' }
};

type StoredChallenge = PlanetChallenge & { _attachments?: any };

@Component({
  templateUrl: './challenges-editor.component.html',
  styleUrls: [ './challenges-editor.component.scss' ],
  imports: [
    MaterialModule, ReactiveFormsModule, RouterLink, DecimalPipe, NgClass, ChallengesAnnouncementComponent, FileUploadComponent,
    FormErrorMessagesComponent, PlanetLoadingSpinnerComponent
  ]
})
export class ChallengesEditorComponent implements OnInit, CanComponentDeactivate {

  @ViewChild('scroller') scroller: ElementRef<HTMLElement>;
  private fb = inject(FormBuilder);
  private destroyRef = inject(DestroyRef);
  readonly recipes = CHALLENGE_RECIPES;
  readonly taskTypes = CHALLENGE_TASK_TYPES;
  readonly taskInfo = TASK_TYPES;
  readonly stepLabels = [ $localize`Recipe`, $localize`Targets`, $localize`Dates and rewards`, $localize`Review` ];
  step = 1;
  recipe: ChallengeRecipe | undefined;
  maxEarnable = 0;
  isLoading = false;
  saved: StoredChallenge | undefined;
  savedTaskIds = new Set<string>();
  totals: { earned: number, learners: number } | undefined;
  titles: Record<string, string> = {};
  existingCover: ExistingAttachment[] = [];
  coverState: AttachmentInputState = { retained: [], removed: [], added: [] };
  preview: PlanetChallenge;
  previewProgress: UserProgress;
  form = this.fb.group({
    title: [ '', CustomValidators.required ],
    goal: [ 500, [ Validators.required, Validators.min(1) ] ],
    startDate: [ null as Date | null, CustomValidators.dateValidRequired ],
    endDate: [ null as Date | null, [ CustomValidators.dateValidRequired, CustomValidators.endDateValidator() ] ],
    notificationMessage: [ '' ],
    successMessage: [ '' ],
    tasks: this.fb.array<FormGroup>([])
  });

  get tasks() {
    return this.form.controls.tasks as FormArray<FormGroup>;
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private dialog: MatDialog,
    private challengesService: ChallengesService,
    private challengesProgressService: ChallengesProgressService,
    private challengesManagerService: ChallengesManagerService,
    private coursesService: CoursesService,
    private dialogsLoadingService: DialogsLoadingService,
    private planetMessageService: PlanetMessageService
  ) {}

  ngOnInit() {
    this.coursesService.requestCourses();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.updatePreview());
    this.updatePreview();
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.load(id);
    }
  }

  private load(id: string) {
    this.isLoading = true;
    this.challengesManagerService.getChallenge(id).pipe(finalize(() => this.isLoading = false)).subscribe({
      next: challenge => {
        this.saved = challenge;
        this.savedTaskIds = new Set(challenge.tasks.map(task => task.id));
        this.existingCover = this.challengesManagerService.existingCover(challenge);
        this.coverState = { retained: [ ...this.existingCover ], removed: [], added: [] };
        challenge.tasks.forEach(task => this.tasks.push(this.taskGroup(task)));
        this.form.patchValue({
          ...challenge,
          startDate: this.challengesService.parseDateBoundary(challenge.startsAt, 'start') ?? null,
          endDate: this.challengesService.parseDateBoundary(challenge.endsAt, 'start') ?? null
        });
        this.step = 4;
        this.challengesManagerService.targetTitles(challenge.tasks).subscribe(titles => this.titles = { ...titles, ...this.titles });
        this.challengesProgressService.groupTotals(this.challengesService.normalizeChallenge(challenge))
          .subscribe(totals => this.totals = totals);
      },
      error: () => {
        this.planetMessageService.showAlert($localize`There was a problem loading the challenge.`);
        this.router.navigate([ '/manager/challenges' ]);
      }
    });
  }

  pickRecipe(recipe: ChallengeRecipe) {
    this.goTo(2);
    if (recipe === this.recipe) {
      return;
    }
    this.recipe = recipe;
    this.tasks.clear();
    recipe.tasks.forEach(task => this.tasks.push(this.taskGroup({ ...task, id: this.challengesManagerService.newTaskId() })));
    this.form.markAsDirty();
  }

  addTask(type: ChallengeTaskType) {
    this.tasks.push(this.taskGroup({ id: this.challengesManagerService.newTaskId(), type, reward: 1 }));
    this.form.markAsDirty();
  }

  removeTask(index: number) {
    this.tasks.removeAt(index);
    this.form.markAsDirty();
  }

  private taskGroup(task: Partial<ChallengeTask>) {
    const count = [ Validators.min(1), CustomValidators.integerValidator ];
    return this.fb.group({
      id: [ task.id ],
      type: [ task.type ],
      targetId: [ task.targetId ?? '', UNTARGETED_TASK_TYPES.includes(task.type) ? [] : Validators.required ],
      courseId: [ task.courseId ?? '' ],
      reward: [ task.reward ?? 0, [ Validators.required, Validators.min(0) ] ],
      countBy: [ task.countBy ?? (task.type === 'login' ? 'day' : 'each') ],
      requiredCount: [ task.requiredCount ?? null, count ],
      maxCount: [ task.maxCount ?? null, count ],
      optional: [ task.optional ?? false ]
    });
  }

  isLocked(task: FormGroup) {
    return this.savedTaskIds.has(task.value.id);
  }

  isRepeatable(task: FormGroup) {
    return this.repeats(task.value);
  }

  // A picked resource is one unit however often it's opened, so only "any resource" can be counted up
  private repeats({ type, targetId }: Partial<ChallengeTask>) {
    return REPEATABLE_TASK_TYPES.includes(type) && !(type === 'resource_open' && targetId);
  }

  paidUpTo(task: FormGroup) {
    return this.challengesService.normalizeTask(task.value).maxCount;
  }

  needsTarget(task: FormGroup) {
    return task.value.type === 'resource_open' || !UNTARGETED_TASK_TYPES.includes(task.value.type);
  }

  // The pickers allow several picks, but a task has one target, so only the first counts
  pickTarget(task: FormGroup) {
    const { type } = task.value;
    if (type === 'resource_open') {
      const resourcesDialog = this.dialog.open(ResourcesPickerDialogComponent, {
        width: '80vw', panelClass: 'fit-screen-dialog', maxHeight: '90vh',
        data: { excludeIds: [], okClick: ([ resource ]: any[]) => {
          this.setTarget(task, resource.doc._id, resource.doc.title);
          this.dialogsLoadingService.stop();
          resourcesDialog.close();
        } }
      });
      return;
    }
    const tablesDialog = this.dialog.open(TablesAddDialogComponent, {
      width: '80vw', panelClass: 'fit-screen-dialog', maxHeight: '90vh',
      data: {
        mode: type === 'team_join' ? 'teams' : 'courses',
        // Learners are sent to the team page, which shows an enterprise as a team
        teamsOnly: true,
        noSpinner: true,
        excludeIds: [],
        requireSteps: type !== 'course_join',
        okClick: ([ { doc } ]: any[]) => {
          if (type === 'team_join') {
            this.setTarget(task, doc._id, doc.name);
          } else if (type === 'exam_pass' || type === 'survey_complete') {
            this.setTarget(task, '', doc.courseTitle, doc._id);
          } else {
            this.setTarget(task, doc._id, doc.courseTitle);
          }
          tablesDialog.close();
        }
      }
    });
  }

  private setTarget(task: FormGroup, targetId: string, title: string, courseId = '') {
    // A picked resource counts once, so its now hidden counts must not keep the form invalid
    const counts = this.repeats({ type: task.value.type, targetId }) ? {} : { requiredCount: null, maxCount: null };
    task.patchValue({ targetId, courseId, ...counts });
    this.titles = { ...this.titles, [targetId || courseId]: title };
    this.form.markAsDirty();
  }

  stepCount(task: FormGroup) {
    return task.value.type === 'course_step' ?
      this.coursesService.local.courses.find(({ _id }) => _id === task.value.targetId)?.steps?.length ?? null :
      null;
  }

  stepOptions(task: FormGroup): { id: string, title: string }[] {
    const field = task.value.type === 'exam_pass' ? 'exam' : 'survey';
    const course = this.coursesService.local.courses.find(({ _id }) => _id === task.value.courseId);
    return (course?.steps ?? []).map((step, index) => ({ id: step[field]?._id, title: step.stepTitle || $localize`Step ${index + 1}` }))
      .filter(({ id }) => id);
  }

  courseTitle(courseId: string) {
    return this.coursesService.getCourseNameFromId(courseId) || this.titles[courseId] || '';
  }

  targetTitle(task: FormGroup): string {
    const { type, targetId, courseId } = task.value;
    if (type === 'exam_pass' || type === 'survey_complete') {
      const stepTitle = this.stepOptions(task).find(({ id }) => id === targetId)?.title;
      return stepTitle ? `${this.courseTitle(courseId)}: ${stepTitle}` : this.courseTitle(courseId);
    }
    if (type === 'resource_open' && !targetId) {
      return $localize`Any resource`;
    }
    return this.courseTitle(targetId);
  }

  targetsPicked() {
    return this.tasks.length > 0 && this.tasks.controls.every(task => task.controls.targetId.valid);
  }

  hasRequiredTask() {
    return this.tasks.controls.some(task => !task.value.optional);
  }

  coverChange(state: AttachmentInputState) {
    this.coverState = state;
    // The upload also reports the saved cover when it first shows
    if (state.added.length || state.removed.length) {
      this.form.markAsDirty();
    }
    this.updatePreview();
  }

  coverPreviewUrl() {
    return this.coverState.added[0]?.previewUrl ?? '';
  }

  submit() {
    if (this.form.invalid || !this.hasRequiredTask()) {
      return;
    }
    if (this.step === 3) {
      this.goTo(4);
    } else {
      this.save();
    }
  }

  previousStep() {
    return this.saved && this.step === 2 ? 4 : this.step - 1;
  }

  // A saved challenge never goes back to recipes, as a recipe replaces the tasks
  canGoTo(step: number) {
    switch (step) {
      case 1: return !this.saved;
      case 2: return !!(this.recipe || this.saved);
      case 3: return this.targetsPicked();
      default: return this.targetsPicked() && this.form.valid && this.hasRequiredTask();
    }
  }

  goTo(step: number) {
    this.step = step;
    this.scroller.nativeElement.scrollTop = 0;
  }

  get currency() {
    return this.challengesService.currencySymbol;
  }

  // Read through the engine's normalizer, so an empty cap shows the one learners are paid up to
  rewardRule(task: Partial<ChallengeTask>) {
    const { reward, countBy, maxCount } = this.challengesService.normalizeTask(task);
    const amount = `${this.currency}${reward}`;
    if (!this.repeats(task)) {
      return $localize`${amount}:reward: once`;
    }
    const each = countBy === 'day' ? $localize`${amount}:reward: per day` : $localize`${amount}:reward: each`;
    return $localize`${each}:reward: · up to ${maxCount}:count:`;
  }

  status(): 'running' | 'upcoming' | 'ended' | 'disabled' {
    const { start, end } = this.challengesService.challengeWindow(this.preview);
    const today = new Date();
    return !this.saved?.enabled ? 'disabled' : start && today < start ? 'upcoming' : end && today > end ? 'ended' : 'running';
  }

  save() {
    this.dialogsLoadingService.start();
    this.challengesManagerService.save(this.challengeDoc(), this.coverState).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe({
      next: () => {
        this.form.markAsPristine();
        this.planetMessageService.showMessage($localize`Challenge saved`);
        this.router.navigate([ '/manager/challenges' ]);
      },
      error: error => this.planetMessageService.showAlert(error?.message === UNPROCESSABLE_IMAGE_ERROR ?
        $localize`Cover image could not be processed. Please choose a JPEG or PNG image.` :
        $localize`There was a problem saving the challenge.`
      )
    });
  }

  // Writes the doc this page loaded, so a change saved elsewhere meanwhile conflicts instead of being overwritten by a later Save
  setEnabled(enabled: boolean) {
    this.dialogsLoadingService.start();
    this.challengesManagerService.setEnabled(this.saved, enabled).pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe({
      next: ({ rev }) => this.saved = { ...this.saved, _rev: rev, enabled },
      error: () => this.planetMessageService.showAlert($localize`There was a problem updating the challenge.`)
    });
  }

  canDeactivate() {
    return this.form.pristine;
  }

  private updatePreview() {
    const challenge = this.challengeDoc();
    this.preview = this.challengesService.normalizeChallenge({
      ...challenge, coverFileName: this.coverState.retained.length ? challenge.coverFileName : undefined
    });
    this.previewProgress = this.challengesProgressService.userProgress(this.preview, []);
    this.maxEarnable = this.preview.tasks.reduce((total, task) => total + this.challengesProgressService.maxEarnable(task), 0);
  }

  private challengeDoc(): PlanetChallenge {
    const { startDate, endDate, tasks, ...fields } = this.form.getRawValue();
    return {
      ...this.saved,
      ...fields,
      type: 'challenge',
      enabled: this.saved?.enabled ?? true,
      startsAt: startDate ? formatDate(startDate) : '',
      endsAt: endDate ? formatDate(endDate) : '',
      tasks: tasks.map(task => this.taskDoc(task))
    };
  }

  private taskDoc({ targetId, courseId, countBy, requiredCount, maxCount, optional, ...task }: any): ChallengeTask {
    return {
      ...task,
      ...(targetId ? { targetId } : {}),
      ...(courseId ? { courseId } : {}),
      ...(this.repeats({ type: task.type, targetId }) ? {
        countBy, ...(requiredCount ? { requiredCount } : {}), ...(maxCount ? { maxCount } : {})
      } : {}),
      ...(optional ? { optional } : {})
    };
  }
}
