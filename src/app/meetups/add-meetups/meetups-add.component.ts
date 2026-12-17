import { Component, OnInit, Input, EventEmitter, Output, HostListener } from '@angular/core';
import { FormArray, FormControl, FormGroup, NonNullableFormBuilder, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { interval, of, race } from 'rxjs';
import { catchError, debounce, finalize, map, switchMap } from 'rxjs/operators';
import { DatePipe, NgClass, NgTemplateOutlet } from '@angular/common';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatDatepickerInput, MatDatepickerToggle, MatDatepicker } from '@angular/material/datepicker';
import { MatRadioGroup, MatRadioButton } from '@angular/material/radio';
import { MatCheckbox } from '@angular/material/checkbox';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatDialogContent, MatDialogActions } from '@angular/material/dialog';

import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { PlanetNumberValidatorDirective } from '@shared/forms/planet-number-validator.directive';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';

import * as constants from '../meetups.constants';
import { CustomValidators } from '../../validators/custom-validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { MeetupAuthorizationContext, MeetupService } from '../meetups.service';

type DatePlaceholder = CouchService['datePlaceholder'];

interface MeetupFormControls {
  title: FormControl<string>;
  description: FormControl<string>;
  startDate: FormControl<string | Date | null>;
  endDate: FormControl<string | Date | null>;
  recurring: FormControl<string>;
  day: FormArray<FormControl<string>>;
  startTime: FormControl<string>;
  endTime: FormControl<string>;
  category: FormControl<string>;
  meetupLocation: FormControl<string>;
  meetupLink: FormControl<string>;
  createdBy: FormControl<string>;
  sourcePlanet: FormControl<string>;
  createdDate: FormControl<number | DatePlaceholder>;
  recurringNumber: FormControl<number | null>;
}

@Component({
  selector: 'planet-meetups-add',
  templateUrl: './meetups-add.component.html',
  styles: [`
    form.form-spacing {
      width: inherit;
    }
    .view-container form {
      min-width: min(385px, 100%);
      max-width: 750px;
    }
  `],
  imports: [
    MatToolbar,
    MatIconButton,
    MatIconAnchor,
    RouterLink,
    MatIcon,
    NgClass,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    FormErrorMessagesComponent,
    PlanetMarkdownTextboxComponent,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatSuffix,
    MatDatepicker,
    MatRadioGroup,
    MatRadioButton,
    MatCheckbox,
    PlanetNumberValidatorDirective,
    NgTemplateOutlet,
    CdkScrollable,
    MatDialogContent,
    MatDialogActions,
    MatButton,
    DatePipe
  ]
})
export class MeetupsAddComponent implements OnInit, CanComponentDeactivate {

  @Input() link: any = {};
  @Input() isDialog = false;
  @Input() editable = true;
  @Input() leaderOfTeamId?: string;
  @Input() meetup: any = {};
  @Input() sync: { type: 'local' | 'sync', planetCode: string };
  @Output() goBackEvent = new EventEmitter<any>();
  message = '';
  meetupForm: FormGroup<MeetupFormControls>;
  readonly dbName = 'meetups'; // database name constant
  categories = constants.categories;
  pageType = 'Add new';
  revision = null;
  id = null;
  days = constants.days;
  localizedDays = this.days.map((day, index) => ({ value: day, labelDate: new Date(2023, 0, 1 + index) }));
  meetupFrequency: string[] = [];
  initialFormValues = '';
  private initialStartDate: string | Date | null = null;
  private initialEndDate: string | Date | null = null;
  hasUnsavedChanges = false;
  private saved = false;
  private meetupBeingEdited: any;
  get dayFormArray(): FormArray<FormControl<string>> {
    return this.meetupForm.controls.day as FormArray<FormControl<string>>;
  }

  constructor(
    private couchService: CouchService,
    private planetMessageService: PlanetMessageService,
    private router: Router,
    private route: ActivatedRoute,
    private fb: NonNullableFormBuilder,
    private userService: UserService,
    private stateService: StateService,
    private meetupService: MeetupService,
    private notificationsService: NotificationsService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.createForm();
  }

  ngOnInit() {
    if (this.meetup._id) {
      if (!this.meetupService.canEditMeetup(this.meetup, this.authorizationContext)) {
        this.showEditDenied();
        this.goBack();
        return;
      }
      this.setMeetupData({ ...this.meetup });
    } else {
      this.createForm();
    }
    if (!this.isDialog && this.route.snapshot.url[0].path === 'update') {
      this.couchService.get('meetups/' + this.route.snapshot.paramMap.get('id')).subscribe(
        data => {
          if (!this.meetupService.canEditMeetup(data, this.authorizationContext)) {
            this.showEditDenied();
            this.navigateToMeetups();
            return;
          }
          this.setMeetupData(data);
          this.captureInitialState();
          this.onFormChanges();
        },
        () => {
          this.planetMessageService.showAlert($localize`There was a problem loading this meetup`);
          this.navigateToMeetups();
        }
      );
    } else {
      this.captureInitialState();
      this.onFormChanges();
    }
  }

  private parseDateValue(value: string | Date | null): number {
    if (!value) {
      return NaN;
    }
    if (value instanceof Date) {
      return value.getTime();
    }
    return Date.parse(value);
  }

  setMeetupData(meetup: any) {
    this.meetupBeingEdited = { ...meetup };
    this.pageType = 'Update';
    this.revision = meetup._rev;
    this.id = meetup._id;
    const dayValues: string[] = Array.isArray(meetup.day) ? meetup.day : [];
    this.meetupFrequency = meetup.recurring === 'daily' ? [] : dayValues;
    meetup.startDate = meetup.startDate ? new Date(meetup.startDate) : null;
    meetup.endDate = meetup.endDate ? new Date(meetup.endDate) : null;
    this.meetupForm.patchValue(meetup);
    this.dayFormArray.clear();
    dayValues.forEach(day => this.dayFormArray.push(this.fb.control(day)));
  }

  private captureInitialState() {
    this.initialFormValues = this.serializeFormValue(this.meetupForm.getRawValue());
    this.initialStartDate = this.meetupForm.controls.startDate.value;
    this.initialEndDate = this.meetupForm.controls.endDate.value;
  }

  private serializeFormValue(formValue: any): string {
    return JSON.stringify({
      ...formValue,
      startDate: formValue.startDate ? this.parseDateValue(formValue.startDate) : null,
      endDate: formValue.endDate ? this.parseDateValue(formValue.endDate) : null,
      day: formValue.day || []
    });
  }

  onFormChanges() {
    this.meetupForm.valueChanges
      .pipe(
        debounce(() => race(interval(200), of(true)))
      )
      .subscribe(formValue => {
        this.hasUnsavedChanges = this.serializeFormValue(formValue) !== this.initialFormValues;
      });
  }

  createForm() {
    this.meetupForm = this.fb.group<MeetupFormControls>({
      title: this.fb.control('', { validators: [ CustomValidators.required ] }),
      description: this.fb.control('', { validators: [ CustomValidators.required ] }),
      startDate: this.fb.control<string | Date | null>(this.meetup?.startDate ?? '', {
        validators: [ Validators.required ]
      }),
      endDate: this.fb.control<string | Date | null>(this.meetup?.endDate ?? '', {
        validators: [ CustomValidators.endDateValidator() ]
      }),
      recurring: this.fb.control('none'),
      day: this.fb.array<FormControl<string>>([]),
      startTime: this.fb.control('', { validators: [ CustomValidators.timeValidator() ] }),
      endTime: this.fb.control('', { validators: [ CustomValidators.timeValidator() ] }),
      category: this.fb.control(''),
      meetupLocation: this.fb.control(''),
      meetupLink: this.fb.control('', { asyncValidators: [ CustomValidators.validLink ] }),
      createdBy: this.fb.control(this.userService.get().name),
      sourcePlanet: this.fb.control(this.stateService.configuration.code),
      createdDate: this.fb.control<number | DatePlaceholder>(this.couchService.datePlaceholder),
      recurringNumber: this.fb.control<number | null>(10, {
        validators: [ Validators.min(2), CustomValidators.integerValidator ]
      })
    }, {
      validators: CustomValidators.meetupTimeValidator()
    });
    this.endDateFollowsStart();
  }

  // An end the member hasn't changed moves with the start if it opened on the start's day, and otherwise is the later of its
  // opening value and the start. It depends only on the current start because Material emits a value per keystroke, so an edit
  // can pass through dates later than the one the member settles on.
  private endDateFollowsStart() {
    const { startDate, endDate } = this.meetupForm.controls;
    startDate.valueChanges.subscribe(start => {
      if (start && this.initialEndDate && endDate.pristine) {
        const oneDay = new Date(this.initialStartDate).toDateString() === new Date(this.initialEndDate).toDateString();
        endDate.setValue(oneDay || new Date(start) > new Date(this.initialEndDate) ? start : this.initialEndDate);
      }
    });
  }

  onSubmit() {
    // Leaving waits for a session check, so the form stays clickable after a create lands
    if (this.meetupForm.invalid || this.saved) {
      return;
    }
    const dayFormArray = this.dayFormArray;
    dayFormArray.updateValueAndValidity();
    const meetupValue = this.meetupForm.getRawValue();
    const meetup = {
      ...meetupValue,
      startTime: this.changeTimeFormat(meetupValue.startTime),
      endTime: this.changeTimeFormat(meetupValue.endTime),
      link: this.link,
      sync: this.sync
    };
    if (this.pageType === 'Update') {
      this.updateMeetup(meetup);
    } else {
      this.addMeetup(meetup);
    }
    this.hasUnsavedChanges = false;
  }

  changeTimeFormat(time: string): string {
    if (time && time.length < 5) {
      return '0' + time;
    }
    return time;
  }

  updateMeetup(meetupInfo) {
    if (!this.meetupService.canEditMeetup(this.meetupBeingEdited, this.authorizationContext)) {
      this.showEditDenied();
      return;
    }
    // Ownership and placement stay with the stored meetup; form defaults and route inputs would otherwise rewrite them
    const { createdBy, sourcePlanet, link, sync } = this.meetupBeingEdited;
    this.dialogsLoadingService.start();
    this.couchService.updateDocument(this.dbName, {
      ...meetupInfo,
      createdBy,
      sourcePlanet,
      link,
      sync,
      _id: this.id,
      _rev: this.revision,
      startDate: this.parseDateValue(meetupInfo.startDate),
      endDate: this.parseDateValue(meetupInfo.endDate)
    }).pipe(
      switchMap((res) => this.notificationsService.notifyMeetupChange(meetupInfo, this.id).pipe(
        catchError((err) => {
          console.error('Failed to notify meetup participants', err);
          return of(null);
        }),
        map(() => res)
      )),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe((res) => {
      this.saved = true;
      this.goBack(res);
      this.planetMessageService.showMessage($localize`Edited event: ${meetupInfo.title}`);
    }, () => this.saveFailed());
  }

  addMeetup(meetupInfo) {
    this.dialogsLoadingService.start();
    this.couchService.updateDocument(this.dbName, {
      ...meetupInfo,
      startDate: this.parseDateValue(meetupInfo.startDate),
      endDate: this.parseDateValue(meetupInfo.endDate),
    }).pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe((res) => {
      this.saved = true;
      this.goBack(res);
      this.planetMessageService.showMessage($localize` Added event: ${meetupInfo.title}`);
    }, () => this.saveFailed());
  }

  private saveFailed() {
    this.hasUnsavedChanges = true;
    this.planetMessageService.showAlert($localize`There was a problem saving your changes.`);
  }

  cancel() {
    this.goBack();
  }

  goBack(res?) {
    if (this.isDialog) {
      this.goBackEvent.emit(res);
    } else {
      this.router.navigate([ '/meetups' ]);
    }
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

  onDayChange(day: string, isChecked: boolean) {
    const dayFormArray = this.dayFormArray;
    if (isChecked) {
      // add to day array if checked
      dayFormArray.push(this.fb.control(day));
    } else {
      // remove from day array if unchecked
      const index = dayFormArray.controls.findIndex(control => control.value === day);
      if (index >= 0) {
        dayFormArray.removeAt(index);
      }
    }
    // The day checkboxes aren't form controls, so nothing else marks the form dirty for Save.
    dayFormArray.markAsDirty();
    dayFormArray.updateValueAndValidity();
  }

  toggleDaily(val: string, showCheckbox: boolean) {
    const dayFormArray = this.dayFormArray;
    dayFormArray.clear();
    dayFormArray.clearValidators();

    switch (val) {
      // add all days to the array if the course is daily
      case 'daily':
        this.days.forEach((day) => {
          dayFormArray.push(this.fb.control(day));
        });
        break;
      case 'weekly':
        dayFormArray.setValidators(CustomValidators.atLeastOneDaySelected());
        const startDateValue = this.meetupForm.controls.startDate.value;
        if (startDateValue) {
          const startDateObj = startDateValue instanceof Date ? startDateValue : new Date(startDateValue);
          const dayOfWeek = this.days[startDateObj.getDay()];
          if (dayOfWeek) {
            dayFormArray.push(this.fb.control(dayOfWeek));
          }
        }
        break;

      default:
        break;
    }
    dayFormArray.updateValueAndValidity();
  }

  openNativePicker(input: HTMLInputElement): void {
    if (input.disabled || input.readOnly) {
      return;
    }
    if (!input.showPicker) {
      input.focus();
      return;
    }
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  }

  private get authorizationContext(): MeetupAuthorizationContext {
    return {
      leaderOfTeamId: this.leaderOfTeamId,
      readOnly: !this.editable || !!this.route.snapshot.data?.parent
    };
  }

  private showEditDenied() {
    this.planetMessageService.showAlert($localize`You are not authorized to edit this meetup`);
  }

  private navigateToMeetups() {
    this.router.navigate([ this.route.snapshot.data?.parent ? '/manager/meetups' : '/meetups' ]);
  }

}
