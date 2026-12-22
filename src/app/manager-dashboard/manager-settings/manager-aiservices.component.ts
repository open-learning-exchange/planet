import { Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormControl, FormGroup, NonNullableFormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { of, Subject } from 'rxjs';
import { catchError, finalize, map, switchMap, takeUntil } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatCard, MatCardHeader, MatCardTitle, MatCardContent } from '@angular/material/card';
import { MatList, MatListItem, MatListItemTitle } from '@angular/material/list';
import { MatFormField, MatHint, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSlideToggle } from '@angular/material/slide-toggle';
import { MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle } from '@angular/material/expansion';
import { MatTooltip } from '@angular/material/tooltip';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { baseContextPrompt, courseHelpPrompt } from '@shared/ai/ai-prompts.constants';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';

import { AIServiceStatus, ProviderDiscovery } from '../../chat/chat.model';
import { ConfigurationService } from '../../configuration/configuration.service';
import { ManagerKeysComponent } from './manager-keys.component';

interface ConfigFormControls {
  streaming: FormControl<boolean>;
  webSearch: FormControl<boolean>;
  models: FormGroup<Record<string, FormControl<string>>>;
  generalChatPrompt: FormControl<string>;
  courseChatPrompt: FormControl<string>;
}

interface AIConfiguration {
  [key: string]: unknown;
  streaming?: boolean;
  webSearch?: boolean;
  models?: Record<string, string>;
  promptProfiles?: Record<string, string>;
}

@Component({
  templateUrl: './manager-aiservices.component.html',
  styleUrls: ['./manager-settings.shared.scss'],
  imports: [
    MatToolbar,
    MatIconButton,
    RouterLink,
    MatIcon,
    FormsModule,
    ReactiveFormsModule,
    MatCard,
    MatCardHeader,
    MatCardTitle,
    MatCardContent,
    MatList,
    MatListItem,
    MatListItemTitle,
    MatFormField,
    MatLabel,
    MatHint,
    MatInput,
    MatSlideToggle,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatTooltip,
    MatButton,
    ManagerKeysComponent,
    PlanetLoadingSpinnerComponent
  ]
})
export class ManagerAIServicesComponent implements OnInit, OnDestroy {
  @ViewChild(ManagerKeysComponent) keysCard: ManagerKeysComponent;
  configuration: AIConfiguration = {};
  configForm: FormGroup<ConfigFormControls>;
  discovery: ProviderDiscovery = { state: 'loading' };
  labels: Record<string, string> = {};
  readonly defaultPrompt = baseContextPrompt.trim();
  readonly defaultCourseHelpPrompt = courseHelpPrompt.trim();
  private unsubscribe$ = new Subject<void>();

  constructor(
    private fb: NonNullableFormBuilder,
    private configurationService: ConfigurationService,
    private planetMessageService: PlanetMessageService,
    private router: Router,
    private stateService: StateService,
    private dialogsLoadingService: DialogsLoadingService,
    private aiChatService: AiChatService
  ) {}

  ngOnInit() {
    this.configuration = this.stateService.configuration;
    this.configForm = this.fb.group({
      streaming: this.fb.control(!!this.configuration.streaming),
      webSearch: this.fb.control(!!this.configuration.webSearch),
      models: this.fb.group<Record<string, FormControl<string>>>({}),
      generalChatPrompt: this.fb.control(this.configuration.promptProfiles?.general_chat || ''),
      courseChatPrompt: this.fb.control(this.configuration.promptProfiles?.course_help || '')
    });
    this.aiChatService.refreshAIProviders();
    this.aiChatService.providerDiscovery$.pipe(takeUntil(this.unsubscribe$)).subscribe((discovery) => {
      this.discovery = discovery;
      if (discovery.state === 'loaded') {
        this.setProviders(discovery.providers);
      }
    });
  }

  ngOnDestroy() {
    this.unsubscribe$.next();
    this.unsubscribe$.complete();
  }

  retry() {
    this.aiChatService.refreshAIProviders();
    if (this.keysCard.statusFailed) {
      this.keysCard.loadStatus();
    }
  }

  private setProviders(providers: AIServiceStatus[]) {
    const models = this.configuration.models || {};
    this.labels = Object.fromEntries(providers.map(({ name, label }) => [ name, label ]));
    providers.forEach(({ name }) => this.configForm.controls.models.addControl(name, this.fb.control(models[name] || '')));
  }

  saveConfig() {
    if (!this.configuration?._id || !this.configForm.valid) {
      return;
    }
    this.dialogsLoadingService.start();
    const { streaming, webSearch, models, generalChatPrompt, courseChatPrompt } = this.configForm.getRawValue();
    const trimmedModels = Object.fromEntries(Object.entries(models).map(([ name, model ]) => [ name, model.trim() ]));
    const configPatch = {
      streaming,
      webSearch,
      models: { ...this.configuration.models, ...trimmedModels },
      promptProfiles: {
        ...this.configuration.promptProfiles,
        general_chat: generalChatPrompt.trim() || this.defaultPrompt,
        course_help: courseChatPrompt.trim() || this.defaultCourseHelpPrompt
      }
    };
    this.keysCard.saveKeys().pipe(
      switchMap(() => this.configurationService.patchLocalConfiguration(configPatch)),
      switchMap(() => this.configurationService.reloadGatewayConfiguration().pipe(map(() => true), catchError(() => of(false)))),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(
      (reloaded) => {
        this.stateService.requestData('configurations', 'local');
        this.router.navigate([ '/manager' ]);
        if (reloaded) {
          this.aiChatService.refreshAIProviders();
          this.planetMessageService.showMessage($localize`Configuration Updated Successfully`);
        } else {
          this.planetMessageService.showAlert(
            $localize`Configuration saved, but the chat service did not pick it up. Save again to retry, or it applies at the next restart`
          );
        }
      },
      err => {
        this.planetMessageService.showAlert($localize`There was an error updating the configuration`);
      }
    );
  }

}
