import { Component, Input, Output, EventEmitter, OnDestroy, ViewEncapsulation, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NonNullableFormBuilder, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { MatListItemTitle, MatListItemMeta } from '@angular/material/list';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatChipSet, MatChip, MatChipRemove } from '@angular/material/chips';
import { MatIcon } from '@angular/material/icon';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import {
  PlanetStepListComponent,
  PlanetStepListItemComponent,
  PlanetStepListNumberDirective,
  PlanetStepListFormDirective,
  PlanetStepListActionsDirective
} from '@shared/forms/planet-step-list.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';

import { CoursesService } from '../courses.service';
import { ResourcesPickerDialogComponent } from '../../resources/resources-picker-dialog.component';
import { CoursesIconComponent, courseIcons } from '../courses-icon.component';
import { ResourcesIconComponent } from '../../resources/resources-icon.component';

interface CoursesStepForm {
  stepTitle: FormControl<string>;
  description: FormControl<string>;
  passingRequired: FormControl<boolean>;
}

@Component({
  selector: 'planet-courses-step',
  templateUrl: 'courses-step.component.html',
  styleUrls: ['courses-step.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    PlanetStepListComponent, PlanetStepListItemComponent, MatListItemTitle, MatListItemMeta,
    CoursesIconComponent, PlanetStepListNumberDirective, PlanetStepListFormDirective,
    ReactiveFormsModule, MatFormField, MatLabel, MatInput, PlanetMarkdownTextboxComponent,
    MatError, FormErrorMessagesComponent, MatChipSet, MatChip, RouterLink, MatChipRemove, MatIcon,
    PlanetStepListActionsDirective, TruncateTextPipe, ResourcesIconComponent, MatSlideToggle, MatIconButton, MatTooltip
  ]
})
export class CoursesStepComponent implements OnDestroy {

  @Input() steps: any[];
  @Output() stepsChange = new EventEmitter<any>();
  @Output() stepEditorOpenChange = new EventEmitter<boolean>();

  stepForm: FormGroup<CoursesStepForm>;
  dialogRef: MatDialogRef<ResourcesPickerDialogComponent>;
  activeStep: any;
  activeStepIndex = -1;
  courseIcons = courseIcons;
  private onDestroy$ = new Subject<void>();
  @ViewChild(PlanetStepListComponent) stepListComponent: PlanetStepListComponent;

  get examButtonLabel(): string {
    return this.activeStep?.exam ? $localize`Update Test` : $localize`Add Test`;
  }

  get surveyButtonLabel(): string {
    return this.activeStep?.survey ? $localize`Update Survey` : $localize`Add Survey`;
  }

  constructor(
    private router: Router,
    private fb: NonNullableFormBuilder,
    private dialog: MatDialog,
    private coursesService: CoursesService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.stepForm = this.fb.group<CoursesStepForm>({
      stepTitle: this.fb.control(''),
      description: this.fb.control(''),
      passingRequired: this.fb.control(false)
    });
    this.stepForm.valueChanges.pipe(takeUntil(this.onDestroy$)).subscribe(value => {
      this.steps[this.activeStepIndex] = { ...this.activeStep, ...value };
      this.activeStep = this.steps[this.activeStepIndex];
      this.stepsChange.emit(this.steps);
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  stepClick(index: number) {
    this.activeStepIndex = index;
    if (index > -1) {
      this.activeStep = this.steps[index];
      this.stepForm.patchValue({
        ...this.steps[index],
        passingRequired: !!this.steps[index].passingRequired
      });
    }
    this.stepEditorOpenChange.emit(index > -1);
  }

  addResources() {
    this.dialogRef = this.dialog.open(ResourcesPickerDialogComponent, {
      width: '80vw',
      data: {
        okClick: this.resourcsDialogOkClick.bind(this),
        excludeIds: this.steps[this.activeStepIndex].resources.map((resource: any) => resource._id),
        canAdd: true
      }});
  }

  resourcsDialogOkClick(selected: any) {
    this.steps[this.activeStepIndex].resources = [
      ...this.steps[this.activeStepIndex].resources,
      ...selected.map(res => res.doc)
    ];
    this.activeStep = this.steps[this.activeStepIndex];
    this.stepsChange.emit(this.steps);
    this.dialogsLoadingService.stop();
    this.dialogRef.close();
  }

  removeResource(position: number) {
    const resources = this.steps[this.activeStepIndex]?.resources;
    if (!resources || position < 0 || position >= resources.length) {
      return;
    }
    resources.splice(position, 1);
    this.activeStep = this.steps[this.activeStepIndex];
    this.stepsChange.emit(this.steps);
  }

  addExam(type = 'exam') {
    this.coursesService.stepIndex = this.activeStepIndex;
    if (this.activeStep[type]) {
      this.router.navigate([ '/courses/update/exam/', this.activeStep[type]._id, { type } ]);
    } else {
      this.router.navigate([ '/courses/exam/', { type } ]);
    }
  }

  removeExam(type: 'exam' | 'survey') {
    const { [type]: exam, ...step } = this.activeStep;
    const question = type === 'exam' ? $localize`Remove this test from the step?` : $localize`Remove this survey from the step?`;
    const unlocks = type === 'exam' && step.passingRequired ? ' ' + $localize`The next step will no longer wait for a passing score.` : '';
    this.dialog.open(DialogsPromptComponent, {
      data: {
        showMainParagraph: false,
        displayName: exam.name,
        extraMessage: `${question} ${$localize`Learners' results stay in Submissions.`}${unlocks}`
      }
    }).afterClosed().subscribe(confirmed => {
      if (!confirmed) {
        return;
      }
      this.steps[this.activeStepIndex] = type === 'exam' ? { ...step, passingRequired: false } : step;
      this.activeStep = this.steps[this.activeStepIndex];
      // The form writes every field back on the next edit, so its toggle has to match the step
      this.stepForm.controls.passingRequired.setValue(this.activeStep.passingRequired, { emitEvent: false });
      this.stepsChange.emit(this.steps);
    });
  }

  stepsMoved(steps) {
    this.steps = steps;
    this.stepsChange.emit(this.steps);
  }

  toList() {
    if (this.stepListComponent) {
      this.stepListComponent.toList();
    }
  }

}
