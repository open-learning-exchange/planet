import { Component, OnInit, HostListener, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, Router, ParamMap } from '@angular/router';
import { FormControl, FormGroup, NonNullableFormBuilder, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { finalize, switchMap } from 'rxjs/operators';
import { of, forkJoin, interval, race } from 'rxjs';
import { debounce } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatCheckbox } from '@angular/material/checkbox';

import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { CouchService } from '@shared/database/couchdb.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { PlanetNumberValidatorDirective } from '@shared/forms/planet-number-validator.directive';
import { PlanetRoundDirective } from '@shared/forms/planet-round.directive';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';

import { HealthService } from './health.service';
import { conditions, conditionAndTreatmentFields } from './health.constants';
import { CustomValidators } from '../validators/custom-validators';

interface HealthEventFormControls {
  temperature: FormControl<number | null>;
  pulse: FormControl<number | null>;
  bp: FormControl<string>;
  height: FormControl<number | null>;
  weight: FormControl<number | null>;
  vision: FormControl<string>;
  hearing: FormControl<string>;
  notes: FormControl<string>;
  diagnosis: FormControl<string>;
  treatments: FormControl<string>;
  medications: FormControl<string>;
  immunizations: FormControl<string>;
  allergies: FormControl<string>;
  xrays: FormControl<string>;
  tests: FormControl<string>;
  referrals: FormControl<string>;
  conditions: FormControl<Record<string, boolean>>;
}

type HealthEventFormFields = keyof HealthEventFormControls;

@Component({
  templateUrl: './health-event.component.html',
  styleUrls: ['./health-update.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatToolbar,
    MatIconButton,
    MatIcon,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    PlanetNumberValidatorDirective,
    PlanetRoundDirective,
    MatError,
    FormErrorMessagesComponent,
    MatCheckbox,
    PlanetMarkdownTextboxComponent,
    MatButton
  ]
})
export class HealthEventComponent implements OnInit, CanComponentDeactivate {

  healthForm: FormGroup<HealthEventFormControls>;
  conditions = conditions;
  dialogPrompt: MatDialogRef<DialogsPromptComponent>;
  event: any = {};
  initialFormValues: any;
  hasUnsavedChanges = false;

  constructor(
    private fb: NonNullableFormBuilder,
    private healthService: HealthService,
    private router: Router,
    private route: ActivatedRoute,
    private userService: UserService,
    private stateService: StateService,
    private couchService: CouchService,
    private dialog: MatDialog,
    private planetMessageService: PlanetMessageService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.healthForm = this.fb.group({
      temperature: this.fb.control<number | null>(null, { validators: [ Validators.min(1) ] }),
      pulse: this.fb.control<number | null>(null, { validators: [ Validators.min(1) ] }),
      bp: this.fb.control('', { validators: [ CustomValidators.bpValidator ] }),
      height: this.fb.control<number | null>(null, { validators: [ Validators.min(1) ] }),
      weight: this.fb.control<number | null>(null, { validators: [ Validators.min(1) ] }),
      vision: this.fb.control(''),
      hearing: this.fb.control(''),
      notes: this.fb.control(''),
      diagnosis: this.fb.control(''),
      treatments: this.fb.control(''),
      medications: this.fb.control(''),
      immunizations: this.fb.control(''),
      allergies: this.fb.control(''),
      xrays: this.fb.control(''),
      tests: this.fb.control(''),
      referrals: this.fb.control(''),
      conditions: this.fb.control<Record<string, boolean>>({})
    });
  }

  ngOnInit() {
    this.route.paramMap.pipe(switchMap((params: ParamMap) => {
      const eventId = params.get('eventId');
      if (!eventId) {
        return of([ [ 'new' ], 0 ]);
      }
      return forkJoin([
        this.healthService.getHealthData(params.get('id'), { docId: eventId }),
        this.couchService.currentTime()
      ]);
    })).subscribe(([ [ event ], time ]: [ any[], number ]) => {
      if (event !== 'new' && (time - event.updatedDate) > 300000) {
        this.planetMessageService.showAlert($localize`This examination can no longer be changed.`);
        this.goBack();
        return;
      }
      this.event = event === 'new' ? { _id: this.healthService.generateKey(16) } : event;
      this.healthForm.patchValue(this.event);
      this.onFormChanges();
      this.captureInitialState();
    });
  }

  private captureInitialState() {
    const formValue = this.healthForm.getRawValue();
    const processedForm = this.transformFormValue(formValue);

    this.initialFormValues = JSON.stringify(processedForm);
  }

  private processConditions(inputConditions: Record<string, boolean> | null | undefined): Record<string, boolean> {
    const processedConditions = Object.keys(inputConditions || {}).reduce<Record<string, boolean>>((acc, key) => {
      if (inputConditions && inputConditions[key]) {
        acc[key] = true;
      }
      return acc;
    }, {});
    return processedConditions;
  }

  onFormChanges() {
    this.healthForm.valueChanges
      .pipe(
        debounce(() => race(interval(200), of(true)))
      )
      .subscribe((formValue) => {
        const processedForm = this.transformFormValue(formValue);

        const currentState = JSON.stringify(processedForm);
        this.hasUnsavedChanges = currentState !== this.initialFormValues;
      });
  }

  onSubmit() {
    if (!this.healthForm.valid) {
      return;
    }
    const checkFields: HealthEventFormFields[] = [ 'temperature', 'pulse', 'bp', 'height', 'weight' ];
    const promptFields = checkFields.filter((field) => !this.isFieldValueExpected(field))
      .map(field => ({ field, value: this.healthForm.controls[field].value }));
    if (promptFields.length) {
      this.showWarning(promptFields);
    } else {
      this.dialogsLoadingService.start();
      this.saveEvent().pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe(() => {
        this.hasUnsavedChanges = false;
        this.goBack();
      }, () => this.showSaveError());
    }
  }

  isEmptyForm() {
    const isConditionsEmpty = (values) => typeof values === 'object' && Object.values(values).every(value => !value);
    return Object.values(this.healthForm.controls)
      .every(({ value }) => value === null || /^\s*$/.test(value) || isConditionsEmpty(value));
  }

  goBack() {
    // Let the router guard handle the unsaved changes prompt
    this.router.navigate([ '..' ], { relativeTo: this.route });
  }

  conditionChange(condition: string) {
    const currentConditions = this.healthForm.controls.conditions.value || {};
    this.healthForm.controls.conditions.setValue({
      ...currentConditions,
      [condition]: currentConditions[condition] !== true
    });
  }

  showWarning(invalidFields) {
    this.hasUnsavedChanges = false;
    this.dialogPrompt = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: this.saveEvent(),
          onNext: (data) => {
            this.dialogPrompt.close(true);
            this.goBack();
          },
          onError: () => this.showSaveError()
        },
        displayName: '',
        showMainParagraph: false,
        extraMessage: $localize`The value(s) of the following are not in the normal range.
         Click <b>Cancel</b> to fix or click <b>OK</b> to submit.`,
        showLabels: invalidFields
      }
    });
    this.dialogPrompt.afterClosed().subscribe(result => {
      this.hasUnsavedChanges = !result;
    });
  }

  showSaveError() {
    this.planetMessageService.showAlert($localize`There was an error saving the examination`);
  }

  isFieldValueExpected(field: HealthEventFormFields) {
    const value = this.healthForm.controls[field].value;
    const limits = {
      temperature: { min: 30, max: 45 },
      pulse: { min: 30, max: 300 },
      height: { min: 30, max: 275 },
      weight: { min: 0, max: 500 },
      bp: 'n/a'
    };
    if (value === null || value === '' || !limits[field]) {
      return true;
    }
    if (field === 'bp') {
      return typeof value === 'string'
        ? /^(([6-9])(\d)|([1-2])(\d){2}|(300))\/(([4-9])(\d)|(1)(\d){2}|(200))$/.test(value)
        : true;
    }
    const fieldLimit = limits[field] as { min: number, max: number };
    return (value as number) >= fieldLimit.min && (value as number) <= fieldLimit.max;
  }

  saveEvent() {
    const formValue = this.healthForm.getRawValue();

    return this.healthService.addEvent(
      this.route.snapshot.params.id,
      this.userService.get()._id,
      this.event,
      {
        ...formValue,
        selfExamination: this.route.snapshot.params.id === this.userService.get()._id,
        createdBy: this.userService.get()._id,
        planetCode: this.stateService.configuration.code,
        hasInfo: conditionAndTreatmentFields.some(key => {
          const value = formValue[key as HealthEventFormFields];
          return typeof value === 'string' ? value !== null && value !== '' : value !== null;
        })
      }
    );
  }

  private transformFormValue(formValue: Partial<ReturnType<typeof this.healthForm.getRawValue>>) {
    const numericFieldSet = new Set<HealthEventFormFields>([ 'temperature', 'pulse', 'height', 'weight' ]);

    return (Object.keys(formValue) as Array<HealthEventFormFields>).reduce((acc, key) => {
      const value = formValue[key];
      if (numericFieldSet.has(key)) {
        acc[key] = value === null ? undefined : Number(value);
      } else if (key === 'conditions') {
        acc[key] = this.processConditions(value as Record<string, boolean> | null | undefined);
      } else {
        acc[key] = value;
      }
      return acc;
    }, {} as Record<HealthEventFormFields, unknown>);
  }

  canDeactivate(): boolean {
    return !this.hasUnsavedChanges;
  }

  @HostListener('window:beforeunload', [ '$event' ])
  unloadNotification($event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      $event.returnValue = warningMsg;
    }
  }
}
