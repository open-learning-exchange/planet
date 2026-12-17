import { Component, OnInit, ViewEncapsulation, OnDestroy, HostListener, ViewChild } from '@angular/core';
import { FormArray, FormControl, FormGroup, NonNullableFormBuilder, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest, Subject, interval, merge, of, race } from 'rxjs';
import { catchError, takeUntil, debounce, filter, finalize, startWith, take, switchMap, tap } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';
import { MatFormField, MatLabel, MatError, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatDatepickerInput, MatDatepickerToggle, MatDatepicker } from '@angular/material/datepicker';
import { MatListItemTitle, MatListItemMeta } from '@angular/material/list';
import { MatCheckbox } from '@angular/material/checkbox';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { StateService } from '@shared/state.service';
import { PlanetStepListComponent, PlanetStepListItemComponent } from '@shared/forms/planet-step-list.component';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { FileUploadComponent } from '@shared/forms/file-upload.component';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { FullNamePipe } from '@shared/text/full-name.pipe';
import { UploadService } from '@shared/uploads/upload.service';

import { UsersAchievementsService } from './users-achievements.service';
import { CustomValidators } from '../../validators/custom-validators';
import { ValidatorService } from '../../validators/validator.service';

type DateValue = string | Date;
type DateSortOrder = 'none' | 'asc' | 'desc';

interface AchievementFormControls {
  title: FormControl<string>;
  description: FormControl<string>;
  link: FormControl<string>;
  date: FormControl<DateValue>;
}

interface ReferenceFormControls {
  name: FormControl<string>;
  relationship: FormControl<string>;
  phone: FormControl<string>;
  email: FormControl<string>;
}

interface LinkFormControls {
  title: FormControl<string>;
  url: FormControl<string>;
}

interface EditFormControls {
  purpose: FormControl<string>;
  goals: FormControl<string>;
  achievementsHeader: FormControl<string>;
  achievements: FormArray<AchievementFormGroup>;
  references: FormArray<ReferenceFormGroup>;
  links: FormArray<LinkFormGroup>;
  otherInfo: FormArray<FormControl<any>>;
  sendToNation: FormControl<boolean>;
  dateSortOrder: FormControl<DateSortOrder>;
}

interface ProfileFormControls {
  firstName: FormControl<string>;
  middleName: FormControl<string>;
  lastName: FormControl<string>;
  birthDate: FormControl<DateValue>;
  birthplace: FormControl<string>;
}

type AchievementFormGroup = FormGroup<AchievementFormControls>;
type ReferenceFormGroup = FormGroup<ReferenceFormControls>;
type LinkFormGroup = FormGroup<LinkFormControls>;

@Component({
  templateUrl: './users-achievements-update.component.html',
  styleUrls: ['users-achievements-update.scss'],
  encapsulation: ViewEncapsulation.None,
  imports: [
    MatToolbar,
    MatIconButton,
    MatIcon,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    FormErrorMessagesComponent,
    MatDatepickerInput,
    MatDatepickerToggle,
    MatSuffix,
    MatDatepicker,
    PlanetMarkdownTextboxComponent,
    MatAnchor,
    PlanetStepListComponent,
    PlanetStepListItemComponent,
    MatListItemTitle,
    MatListItemMeta,
    MatButton,
    MatCheckbox,
    MatTooltip,
    FileUploadComponent,
    TruncateTextPipe,
    FullNamePipe
  ]
})
export class UsersAchievementsUpdateComponent implements OnInit, OnDestroy, CanComponentDeactivate {
  user = this.userService.get();
  configuration = this.stateService.configuration;
  docInfo = { _id: this.user._id + '@' + this.configuration.code, _rev: undefined };
  readonly dbName = 'achievements';
  readonly resumeAttachmentKey = 'resume.pdf';
  readonly maxResumeSizeMb = 512;
  achievementNotFound = false;
  editForm!: FormGroup<EditFormControls>;
  profileForm!: FormGroup<ProfileFormControls>;
  achievementsUpdateForm!: FormGroup<{ profile: FormGroup<ProfileFormControls>, edit: FormGroup<EditFormControls> }>;
  private onDestroy$ = new Subject<void>();
  initialFormValues: any;
  hasUnsavedChanges = false;
  submitAttempted = false;
  currentResumeFileName = '';
  resumeFile: File | null = null;
  resumeUploadError = '';
  resumeMarkedForDeletion = false;
  existingResumeAttachment: any = null;
  private submitAfterPending = false;
  @ViewChild('resumeInput') resumeInput?: FileUploadComponent;
  get achievements(): FormArray<AchievementFormGroup> {
    return this.editForm.controls.achievements;
  }
  get references(): FormArray<ReferenceFormGroup> {
    return this.editForm.controls.references;
  }
  get links(): FormArray<LinkFormGroup> {
    return this.editForm.controls.links;
  }
  minBirthDate: Date = this.userService.minBirthDate;

  constructor(
    private fb: NonNullableFormBuilder,
    private couchService: CouchService,
    private route: ActivatedRoute,
    private router: Router,
    private userService: UserService,
    private planetMessageService: PlanetMessageService,
    private usersAchievementsService: UsersAchievementsService,
    private dialogsFormService: DialogsFormService,
    private stateService: StateService,
    private validatorService: ValidatorService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService,
    private uploadService: UploadService
  ) {
    this.createForm();
    this.createProfileForm();
    this.achievementsUpdateForm = this.fb.group({ profile: this.profileForm, edit: this.editForm });
  }

  ngOnInit() {
    this.profileForm.patchValue(this.user);
    this.usersAchievementsService.getAchievements(this.docInfo._id)
      .pipe(
        catchError(() => this.usersAchievementsService.getAchievements(this.user._id))
      )
      .subscribe((achievements) => {
        this.editForm.patchValue({
          purpose: achievements.purpose,
          goals: achievements.goals,
          achievementsHeader: achievements.achievementsHeader,
          sendToNation: achievements.sendToNation,
          dateSortOrder: achievements.dateSortOrder || 'none'
        });
        this.editForm.setControl('achievements', this.buildAchievementsFormArray(achievements.achievements));
        this.editForm.setControl('references', this.buildReferencesFormArray(achievements.references));
        this.editForm.setControl('links', this.buildLinksFormArray(achievements.links));
        // Keeping older otherInfo property so we don't lose this info on database
        this.editForm.setControl('otherInfo', this.buildOtherInfoFormArray(achievements.otherInfo));
        this.currentResumeFileName = achievements.resumeFileName || (achievements._attachments?.[this.resumeAttachmentKey] ?
          this.resumeAttachmentKey : '');
        this.existingResumeAttachment = achievements._attachments?.[this.resumeAttachmentKey] || null;

        if (this.docInfo._id === achievements._id) {
          this.docInfo._rev = achievements._rev;
        }
        this.captureInitialState();
        this.onFormChanges();
      }, (error) => {
        console.log(error);
        this.achievementNotFound = true;
        this.captureInitialState();
        this.onFormChanges();
      });
  }

  private captureInitialState() {
    this.initialFormValues = this.getCurrentState();
  }

  onFormChanges() {
    merge(this.editForm.valueChanges, this.profileForm.valueChanges)
      .pipe(
        debounce(() => race(interval(200), of(true))),
        takeUntil(this.onDestroy$)
      )
      .subscribe(() => this.updateUnsavedChangesFlag());
  }

  ngOnDestroy() {
    this.submitAfterPending = false;
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  createForm() {
    this.editForm = this.fb.group<EditFormControls>({
      purpose: this.fb.control(''),
      goals: this.fb.control(''),
      achievementsHeader: this.fb.control(''),
      achievements: this.fb.array<AchievementFormGroup>([]),
      references: this.fb.array<ReferenceFormGroup>([]),
      links: this.fb.array<LinkFormGroup>([]),
      // Keeping older otherInfo property so we don't lose this info on database
      otherInfo: this.fb.array<FormControl<any>>([]),
      sendToNation: this.fb.control(false),
      dateSortOrder: this.fb.control<DateSortOrder>('none')
    });
  }

  createProfileForm() {
    this.profileForm = this.fb.group<ProfileFormControls>({
      firstName: this.fb.control('', { validators: CustomValidators.required }),
      middleName: this.fb.control(''),
      lastName: this.fb.control('', { validators: CustomValidators.required }),
      birthDate: this.fb.control('', {
        validators: [ CustomValidators.dateValidRequired ],
        asyncValidators: ac => this.validatorService.notDateInFuture$(ac)
      }),
      birthplace: this.fb.control('')
    });
  }

  private buildAchievementsFormArray(achievements: any[] = []) {
    return this.fb.array(achievements.map((achievement) => this.createAchievementGroup(achievement)));
  }

  private buildReferencesFormArray(references: any[] = []) {
    return this.fb.array(references.map((reference) => this.createReferenceGroup(reference)));
  }

  private buildLinksFormArray(links: any[] = []) {
    return this.fb.array(links.map((link) => this.createLinkGroup(link)));
  }

  private buildOtherInfoFormArray(otherInfo: any[] = []): FormArray<FormControl<any>> {
    return this.fb.array(otherInfo.map((otherInfoItem) => this.fb.control(otherInfoItem)));
  }

  private createAchievementGroup(achievement: any = { title: '', description: '', link: '', date: '' }): AchievementFormGroup {
    if (typeof achievement === 'string') {
      achievement = { title: '', description: achievement, link: '', date: '' };
    }
    return this.fb.group<AchievementFormControls>({
      title: this.fb.control(achievement.title || '', { validators: CustomValidators.required }),
      description: this.fb.control(achievement.description || ''),
      link: this.fb.control(achievement.link || '', { asyncValidators: CustomValidators.validLink }),
      date: this.fb.control(achievement.date || '', { asyncValidators: ac => this.validatorService.notDateInFuture$(ac) })
    });
  }

  private createReferenceGroup(reference: any = { name: '' }): ReferenceFormGroup {
    return this.fb.group<ReferenceFormControls>({
      name: this.fb.control(reference.name || '', { validators: CustomValidators.required }),
      relationship: this.fb.control(reference.relationship || ''),
      phone: this.fb.control(reference.phone || ''),
      email: this.fb.control(reference.email || '', { validators: Validators.email })
    });
  }

  private createLinkGroup(link: any = { title: '', url: '' }): LinkFormGroup {
    return this.fb.group<LinkFormControls>({
      title: this.fb.control(link.title || '', { validators: CustomValidators.required }),
      url: this.fb.control(link.url || '', {
        validators: CustomValidators.required,
        asyncValidators: CustomValidators.validLink
      })
    });
  }

  private updateUnsavedChangesFlag() {
    this.hasUnsavedChanges = this.getCurrentState() !== this.initialFormValues;
  }

  private getCurrentState() {
    return JSON.stringify({
      editForm: this.editForm.getRawValue(),
      profileForm: this.profileForm.getRawValue(),
      resume: {
        fileName: this.currentResumeFileName,
        hasPendingUpload: !!this.resumeFile,
        markedForDeletion: this.resumeMarkedForDeletion
      }
    });
  }

  addAchievement(index = -1, achievement = { title: '', description: '', link: '', date: '' }) {
    if (typeof achievement === 'string') {
      achievement = { title: '', description: achievement, link: '', date: '' };
    }
    this.dialogsFormService.openDialogsForm(
      achievement.title !== '' ? $localize`Edit Achievement` : $localize`Add Achievement`,
      [
        { type: 'textbox', name: 'title', placeholder: $localize`Title`, required: true },
        { type: 'date', name: 'date', placeholder: $localize`Date`, required: false },
        { type: 'textbox', name: 'link', placeholder: $localize`Link`, required: false },
        { type: 'textarea', name: 'description', placeholder: $localize`Description`, required: false },
      ],
      this.createAchievementGroup(achievement),
      { onSubmit: (formValue, formGroup) => {
        const achievedAt = formGroup.controls.date.value instanceof Date ? formGroup.controls.date.value.toISOString() :
          formGroup.controls.date.value;
        formGroup.controls.date.setValue(achievedAt);
        this.onDialogSubmit(this.achievements, index)(formValue, formGroup);
      }, closeOnSubmit: true }
    );
  }

  addReference(index = -1, reference: any = { name: '' }) {
    this.dialogsFormService.openDialogsForm(
      reference.name !== '' ? $localize`Edit Reference` : $localize`Add Reference`,
      [
        { type: 'textbox', name: 'name', placeholder: $localize`Name`, required: true },
        { type: 'textbox', name: 'relationship', placeholder: $localize`Relationship`, required: false },
        { type: 'textbox', name: 'phone', placeholder: $localize`Phone Number`, required: false },
        { type: 'textbox', name: 'email', placeholder: $localize`Email`, required: false }
      ],
      this.createReferenceGroup(reference),
      { onSubmit: this.onDialogSubmit(this.references, index), closeOnSubmit: true }
    );
  }

  addLink(index = -1, link: any = { title: '', url: '' }) {
    this.dialogsFormService.openDialogsForm(
      link.title !== '' ? $localize`Edit Link` : $localize`Add Link`,
      [
        { type: 'textbox', name: 'title', placeholder: $localize`Link Title`, required: true },
        { type: 'textbox', name: 'url', placeholder: $localize`URL`, required: true }
      ],
      this.createLinkGroup(link),
      { onSubmit: this.onDialogSubmit(this.links, index), closeOnSubmit: true }
    );
  }

  onDialogSubmit<T extends FormGroup>(formArray: FormArray<T>, index: number) {
    return (formValue: unknown, formGroup: T) => {
      if (formValue === undefined) {
        return;
      }
      this.updateFormArray(formArray, formGroup, index);
    };
  }

  updateFormArray<T extends FormGroup>(formArray: FormArray<T>, value: T, index = -1) {
    if (index === -1) {
      formArray.push(value);
    } else {
      formArray.setControl(index, value);
    }
    if (value?.get?.('date')) {
      formArray.setValue(this.sortDate(formArray.value as any[], this.editForm.controls.dateSortOrder.value || 'none') as any);
    }
  }

  sortAchievements() {
    const sort = this.editForm.controls.dateSortOrder.value === 'asc' ? 'desc' : 'asc';
    this.editForm.controls.dateSortOrder.setValue(sort);
    this.achievements.setValue(this.sortDate(this.achievements.value, sort));
  }

  resetAchievementSort() {
    this.editForm.controls.dateSortOrder.setValue('none');
  }

  sortDate(achievements: any[], sortOrder: DateSortOrder = 'none') {
    if (sortOrder === 'none') {
      return achievements;
    }
    return achievements.sort((a, b) => {
      if (!a.date) {
        return 1;
      }
      const order = sortOrder === 'desc' ? 1 : -1;
      return (a.date < b.date || !b.date) ? order * 1 : order * -1;
    });
  }

  onResumeSelected(file: File) {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      this.resumeFile = null;
      this.resumeUploadError = $localize`Please select a PDF file`;
      this.resumeInput?.clear();
      this.updateUnsavedChangesFlag();
      return;
    }

    if (file.size / 1024 / 1024 > this.maxResumeSizeMb) {
      this.resumeFile = null;
      this.resumeUploadError = $localize`Please select a PDF file smaller than ${this.maxResumeSizeMb} MB`;
      this.resumeInput?.clear();
      this.updateUnsavedChangesFlag();
      return;
    }

    this.resumeFile = file;
    this.resumeUploadError = '';
    this.resumeMarkedForDeletion = false;
    this.updateUnsavedChangesFlag();
  }

  onResumeRejected() {
    this.resumeFile = null;
    this.resumeUploadError = $localize`Please select a PDF file`;
    this.updateUnsavedChangesFlag();
  }

  clearResumeSelection() {
    this.resumeFile = null;
    this.resumeUploadError = '';
    this.resumeInput?.clear();
    this.updateUnsavedChangesFlag();
  }

  removeExistingResume() {
    const dialogRef = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          request: of(true),
          onNext: () => {
            dialogRef.close();
            this.resumeMarkedForDeletion = true;
            this.currentResumeFileName = '';
            this.updateUnsavedChangesFlag();
          },
          onError: () => {}
        },
        showMainParagraph: false,
        spinnerOn: false,
        extraMessage: $localize`Are you sure you want to remove the existing CV/Resume?`,
        displayName: this.currentResumeFileName
      }
    });
  }

  onSubmit() {
    if (this.uploadService.isPending(this.docInfo._id)) {
      this.planetMessageService.showAlert($localize`Your achievements are still uploading. Save your changes once they finish`);
      return;
    }
    this.submitAttempted = true;
    if (this.resumeUploadError) {
      this.planetMessageService.showAlert($localize`Please upload your CV/Resume as a PDF file`);
      return;
    }
    if (this.editForm.pending || this.profileForm.pending) {
      if (this.submitAfterPending) {
        return;
      }
      this.submitAfterPending = true;
      this.submitWhenReady();
      return;
    }
    this.submitAfterPending = false;
    if (this.editForm.valid && this.profileForm.valid) {
      this.submitAttempted = false;
      this.updateAchievements(this.docInfo, this.editForm.value, { ...this.user, ...this.profileForm.value });
      this.hasUnsavedChanges = false;
    }
  }

  private submitWhenReady() {
    combineLatest([
      this.editForm.statusChanges.pipe(startWith(this.editForm.status)),
      this.profileForm.statusChanges.pipe(startWith(this.profileForm.status))
    ]).pipe(
      filter(([ editStatus, profileStatus ]) => editStatus !== 'PENDING' && profileStatus !== 'PENDING'),
      takeUntil(this.onDestroy$),
      take(1)
    ).subscribe(() => {
      if (this.submitAfterPending) {
        this.onSubmit();
      }
    });
  }

  sectionError(section: 'achievements' | 'references' | 'links'): string {
    const index = this.firstInvalidIndex(this.editForm.controls[section]);
    if (index < 0 || !this.submitAttempted) {
      return '';
    }
    const itemNumber = index + 1;
    switch (section) {
      case 'achievements':
        return $localize`Achievement #${itemNumber} has invalid fields`;
      case 'references':
        return $localize`Reference #${itemNumber} has invalid fields`;
      case 'links':
        return $localize`Link #${itemNumber} has invalid fields`;
    }
  }

  private firstInvalidIndex(formArray: FormArray<FormGroup<any>>): number {
    return formArray.controls.findIndex((control) => control.invalid);
  }

  updateAchievements(docInfo, achievements, userInfo) {
    const achievementsDoc: any = {
      ...docInfo,
      ...achievements,
      createdOn: this.configuration.code,
      username: this.user.name,
      parentCode: this.configuration.parentCode
    };

    if (this.resumeFile) {
      achievementsDoc.resumeFileName = this.resumeFile.name;
    } else if (!this.resumeMarkedForDeletion && this.currentResumeFileName) {
      achievementsDoc.resumeFileName = this.currentResumeFileName;
      if (this.existingResumeAttachment) {
        achievementsDoc._attachments = {
          [this.resumeAttachmentKey]: this.existingResumeAttachment
        };
      }
    }

    const savedMessage = $localize`Achievements successfully updated`;
    this.dialogsLoadingService.start();
    if (this.resumeFile) {
      const resumeFile = this.resumeFile;
      const label = $localize`Achievements: ${resumeFile.name}`;
      this.userService.updateUser(userInfo).pipe(finalize(() => this.dialogsLoadingService.stop())).subscribe(() => {
        this.uploadService.start({
          docId: achievementsDoc._id,
          label,
          link: this.router.createUrlTree([ '..' ], { relativeTo: this.route }).toString(),
          bytes: resumeFile.size,
          save: (onProgress) => this.couchService.putDocumentWithFiles(
            this.dbName, achievementsDoc, { [this.resumeAttachmentKey]: resumeFile }, onProgress
          ).pipe(tap(() => this.planetMessageService.showMessage(savedMessage)))
        });
        this.goBack();
        this.planetMessageService.showMessage($localize`Uploading: ${label}`);
      }, () => this.saveFailed());
      return;
    }
    this.couchService.post(this.dbName, achievementsDoc).pipe(
      switchMap((res: any) => {
        docInfo._rev = res.rev;
        return this.userService.updateUser(userInfo);
      }),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(() => {
      this.resumeMarkedForDeletion = false;
      this.planetMessageService.showMessage(savedMessage);
      this.goBack();
    }, () => this.saveFailed());
  }

  private saveFailed() {
    this.hasUnsavedChanges = true;
    this.planetMessageService.showAlert($localize`There was an error updating your achievements`);
  }

  goBack() {
    this.router.navigate([ '..' ], { relativeTo: this.route });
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
