import { Component, ViewChild, Inject, ChangeDetectionStrategy } from '@angular/core';
import { NonNullableFormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatDialogRef, MAT_DIALOG_DATA, MatDialogTitle, MatDialogContent, MatDialogActions } from '@angular/material/dialog';
import { MatStepper, MatStep } from '@angular/material/stepper';
import { StepperSelectionEvent } from '@angular/cdk/stepper';
import { finalize } from 'rxjs/operators';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatSelect, MatSelectTrigger } from '@angular/material/select';
import { MatOption } from '@angular/material/autocomplete';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';

import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';

import { CustomValidators } from '../validators/custom-validators';
import { TeamsService } from '../teams/teams.service';
import { ValidatorService } from '../validators/validator.service';
import { TeamsComponent } from '../teams/teams.component';

interface CommunityLinkForm {
  title: FormControl<string>;
  route: FormControl<string>;
  linkId: FormControl<string>;
  teamType: FormControl<string>;
  icon: FormControl<string>;
  platform: FormControl<string>;
}

interface CommunityLinkSelection {
  db: 'teams' | 'social';
  title: string;
  selector?: { type: 'team' | 'enterprise' };
};

interface TeamSelectionEvent {
  mode: 'team' | 'enterprise';
  teamId: string;
  teamType: string;
};

@Component({
  templateUrl: './community-link-dialog.component.html',
  styles: [`
    .platform-icon {
      vertical-align: middle;
      margin-right: 5px;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    MatFormField,
    MatLabel,
    MatSelect,
    FormsModule,
    MatOption,
    ReactiveFormsModule,
    MatStepper,
    MatStep,
    TeamsComponent,
    MatInput,
    MatError,
    FormErrorMessagesComponent,
    MatSelectTrigger,
    MatIcon,
    MatDialogActions,
    MatButton
  ],
})
export class CommunityLinkDialogComponent {

  @ViewChild('linkStepper') linkStepper: MatStepper;
  selectedLink?: CommunityLinkSelection;
  links: CommunityLinkSelection[] = [
    { db: 'teams', title: $localize`Teams`, selector: { type: 'team' } },
    { db: 'teams', title: $localize`Enterprises`, selector: { type: 'enterprise' } },
    { db: 'social', title: $localize`Web & Social` }
  ];
  linkForm: FormGroup<CommunityLinkForm>;
  socialPlatforms = [
    { value: 'instagram', label: 'Instagram' },
    { value: 'facebook', label: 'Facebook' },
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'discord', label: 'Discord' },
    { value: 'x', label: 'X (Twitter)' },
    { value: 'youtube', label: 'YouTube' },
    { value: 'tiktok', label: 'TikTok' },
    { value: 'website', label: 'Website' }
  ];

  constructor(
    private dialogRef: MatDialogRef<CommunityLinkDialogComponent>,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private fb: NonNullableFormBuilder,
    private teamsService: TeamsService,
    private planetMessageService: PlanetMessageService,
    private validatorService: ValidatorService,
    private dialogsLoadingService: DialogsLoadingService
  ) {
    this.linkForm = this.fb.group({
      title: this.fb.control('', {
        validators: [CustomValidators.required],
        asyncValidators: [ac => this.validatorService.isUnique$('teams', 'title', ac, {})]
      }),
      route: this.fb.control('', { validators: [CustomValidators.required] }),
      linkId: this.fb.control(''),
      teamType: this.fb.control(''),
      icon: this.fb.control(''),
      platform: this.fb.control('')
    });
  }

  get linkTitleForm(): FormControl<string> {
    return this.linkForm.controls.title;
  }

  teamSelect({ mode, teamId, teamType }: TeamSelectionEvent) {
    this.linkForm.controls.route.setValue(this.teamsService.teamLinkRoute(mode, teamId));
    this.linkForm.controls.linkId.setValue(teamId);
    this.linkForm.controls.teamType.setValue(teamType);
    this.linkForm.controls.icon.setValue(mode === 'team' ? 'groups' : 'work');
    this.linkStepper.selected.completed = true;
    this.linkStepper.next();
  }

  linkStepperChange({ selectedIndex }: StepperSelectionEvent) {
    if (selectedIndex === 0 && this.linkForm.pristine !== true) {
      this.linkForm.reset({
        title: '',
        route: '',
        linkId: '',
        teamType: '',
        icon: '',
        platform: ''
      });
    }
  }

  linkSubmit() {
    const linkTitle = this.linkForm.controls.title.value;
    const link = this.linkForm.getRawValue();

    this.dialogsLoadingService.start();
    this.teamsService.createServicesLink(link).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe({
      next: () => {
        this.dialogRef.close();
        this.planetMessageService.showMessage($localize`Added link: ${linkTitle}`);
        this.data.getLinks().subscribe({
          error: () => this.planetMessageService.showAlert(
            $localize`There was a problem refreshing the links. Reload the page to see the new link.`
          )
        });
      },
      error: () => {
        this.planetMessageService.showAlert($localize`Error adding link`);
      }
    });
  }

  cancelForm() {
    this.dialogRef.close();
  }

  onPlatformSelect(platform: string) {
    this.linkForm.controls.icon.setValue(this.socialPlatforms.find(p => p.value === platform)?.value || '');
    this.linkForm.controls.teamType.setValue('social');

    // Apply URL validator for generic Website entries
    const routeCtrl = this.linkForm.controls.route;
    routeCtrl.setAsyncValidators(platform === 'website' ? [CustomValidators.validLink] : []);
    routeCtrl.updateValueAndValidity();
  }

  getPlatformLabel(platform: string): string {
    return this.socialPlatforms.find(p => p.value === platform)?.label || '';
  }
}
