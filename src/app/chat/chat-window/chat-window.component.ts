import { Component, OnInit, OnDestroy, ViewChild, ElementRef, ChangeDetectorRef, Input, afterNextRender } from '@angular/core';
import { NonNullableFormBuilder, FormGroup, FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Subject, Subscription } from 'rxjs';
import { filter, finalize, map, takeUntil } from 'rxjs/operators';
import { NgClass } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { trackByIdVal } from '@shared/tables/table.helpers';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { SubmitDirective } from '@shared/dialogs/submit.directive';

import { CustomValidators } from '../../validators/custom-validators';
import { ConversationForm, AIProvider } from '../chat.model';

type PromptFormGroup = FormGroup<{ prompt: FormControl<string> }>;

const THINKING_TAIL_LENGTH = 600;

const thinkingStep = (reasoning: string) => {
  const headings = [ ...reasoning.matchAll(/^\*\*([^*\n]+)\*\*$/gm) ];
  if (headings.length) {
    return headings[headings.length - 1][1];
  }
  const line = reasoning.replace(/\*\*/g, '').trim().split('\n').pop();
  const sentences = line.match(/[^.!?]+[.!?]/g);
  return sentences ? sentences[sentences.length - 1].trim() : line;
};

const elapsedTime = (since: number) => {
  const seconds = Math.round((Date.now() - since) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

@Component({
  selector: 'planet-chat-window',
  templateUrl: './chat-window.component.html',
  styleUrls: ['./chat-window.scss'],
  imports: [
    PlanetMarkdownComponent,
    NgClass,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatIconButton,
    MatSuffix,
    MatTooltip,
    SubmitDirective,
    MatIcon
  ]
})
export class ChatWindowComponent implements OnInit, OnDestroy {
  @Input() context: any;
  @Input() isEditing: boolean;
  @Input() conversations: any[] | null = null;
  @ViewChild('chatInput') chatInput: ElementRef;
  @ViewChild('chat') chatContainer: ElementRef;
  @ViewChild('submitButton', { read: ElementRef }) submitButton: ElementRef<HTMLButtonElement>;
  private onDestroy$ = new Subject<void>();
  private streamSubscription?: Subscription;
  private fetchSubscription?: Subscription;
  spinnerOn = true;
  isSubmitting = false;
  streaming: boolean;
  disabled = false;
  clearChat = true;
  provider: AIProvider;
  fallbackConversation: any[] = [];
  selectedConversationId: string | null = null;
  promptForm: PromptFormGroup;
  data: ConversationForm = {
    content: '',
    context: '',
  };
  providers: AIProvider[] = [];
  trackByFn = trackByIdVal;

  constructor(
    private changeDetectorRef: ChangeDetectorRef,
    private chatService: AiChatService,
    private fb: NonNullableFormBuilder,
    private planetMessageService: PlanetMessageService,
    private stateService: StateService
  ) {
    // Focusing during ngAfterViewInit left the label unfloated over the placeholder until something else ran change detection
    afterNextRender(() => this.focusInput());
  }

  ngOnInit() {
    if (this.conversations === null) {
      this.conversations = this.fallbackConversation;
    }
    this.createForm();
    this.subscribeToNewChatSelected();
    this.subscribeToSelectedConversation();
    this.subscribeToAIService();
    this.streaming = this.stateService.configuration.streaming;
    this.chatService.listAIProviders().pipe(takeUntil(this.onDestroy$)).subscribe((providers) => {
      this.providers = providers;
    });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
    this.streamSubscription?.unsubscribe();
  }

  subscribeToNewChatSelected() {
    this.chatService.newChatSelected$
      .pipe(takeUntil(this.onDestroy$))
      .subscribe(() => {
        this.resetConversation();
        this.focusInput();
      }, error => {
        console.error('Error subscribing to newChatSelected$', error);
      });
  }

  subscribeToSelectedConversation() {
    this.chatService.selectedConversationId$
      .pipe(
        takeUntil(this.onDestroy$),
        filter(() => {
          if (this.clearChat) {
            this.clearChat = false;
            return false;
          }
          return true;
        }),
        map(({ _id }) => _id),
        filter((id) => id !== this.selectedConversationId)
      )
      .subscribe((id) => {
        this.stopStreaming();
        this.selectedConversationId = id;
        this.fetchConversation(id);
        if (!this.isEditing) {
          this.focusInput();
        }
      }, error => {
        console.error('Error subscribing to selectedConversationId$', error);
      });
  }

  subscribeToAIService() {
    this.chatService.toggleAIService$
      .pipe(takeUntil(this.onDestroy$))
      .subscribe((aiService => {
        this.provider = {
          name: aiService
        };
        if (!this.isEditing) {
          this.focusInput();
        }
      }));
  }

  resetConversation() {
    this.stopStreaming();
    this.fetchSubscription?.unsubscribe();
    this.conversations = [];
    this.selectedConversationId = null;
  }

  createForm() {
    this.promptForm = this.fb.group({
      prompt: this.fb.control('', { validators: [ CustomValidators.required ] }),
    });
  }

  fetchConversation(id: string) {
    this.fetchSubscription?.unsubscribe();
    this.fetchSubscription = this.chatService.getConversation(id).pipe(takeUntil(this.onDestroy$)).subscribe({
      next: (conversation) => this.conversations = conversation.conversations,
      error: () => {
        this.conversations = [];
        this.selectedConversationId = null;
        this.planetMessageService.showAlert($localize`This conversation could not be loaded.`);
      }
    });
  }

  scrollTo(position: 'top' | 'bottom'): void {
    const target = position === 'top' ? 0 : this.chatContainer.nativeElement.scrollHeight;
    this.chatContainer.nativeElement.scrollTo({
      top: target,
      behavior: 'smooth',
    });
  }

  setSelectedConversation(): void {
    if (this.selectedConversationId) {
      this.data = { ...this.data, _id: this.selectedConversationId };
    } else {
      delete this.data._id;
    }
  }

  stopStreaming() {
    this.streamSubscription?.unsubscribe();
    this.spinnerOn = true;
    this.isSubmitting = false;
  }

  streamTurn(content: string) {
    const sentAt = Date.now();
    const turn = {
      id: sentAt.toString(), role: 'user', query: content, response: '', error: false,
      thinking: '', thinkingStep: '', thinkingTime: '', thinkingLive: false
    };
    let reasoning = '';
    this.conversations.push(turn);
    this.streamSubscription = this.chatService.streamPrompt(this.data).pipe(
      finalize(() => turn.thinkingLive = false)
    ).subscribe({
      next: (message) => {
        if (message.type === 'final') {
          this.selectedConversationId = message.couchDBResponse.id;
          this.postSubmit(content);
        } else if (message.type === 'thinking') {
          this.spinnerOn = false;
          reasoning = (reasoning + message.text).slice(-THINKING_TAIL_LENGTH);
          turn.thinking = reasoning.replace(/\*\*/g, '');
          turn.thinkingStep = thinkingStep(reasoning);
          turn.thinkingTime = elapsedTime(sentAt);
          turn.thinkingLive = true;
          this.scrollTo('bottom');
        } else {
          this.spinnerOn = false;
          if (turn.thinkingLive) {
            turn.thinkingTime = elapsedTime(sentAt);
            turn.thinkingLive = false;
          }
          turn.response += message.response;
          this.scrollTo('bottom');
        }
      },
      error: (error: Error) => {
        turn.response = `${turn.response}\n\nError: ${error.message}`.trim();
        turn.error = true;
        this.spinnerOn = true;
        this.isSubmitting = false;
        this.clearPrompt(content);
      }
    });
  }

  postSubmit(content: string) {
    this.spinnerOn = true;
    this.isSubmitting = false;
    this.clearPrompt(content);
    this.chatService.sendConversationSaved(this.selectedConversationId);
  }

  // A draft typed while the reply streamed stays in the box
  clearPrompt(sent: string) {
    if (this.promptForm.controls.prompt.value === sent) {
      this.promptForm.controls.prompt.setValue('');
    }
  }

  onEnter(event: KeyboardEvent) {
    if (event.isComposing || window.matchMedia('(pointer: coarse)').matches) {
      return;
    }
    event.preventDefault();
    this.submitButton.nativeElement.click();
  }

  onSubmit() {
    if (this.promptForm.valid) {
      this.submitPrompt();
    }
  }

  selectProvider(): AIProvider | undefined {
    const configured = this.providers.map((provider) => provider.name);
    const name = configured.includes(this.provider?.name) ? this.provider.name : configured[0];
    return name ? { name } : undefined;
  }

  submitPrompt() {
    this.isSubmitting = true;
    const content = this.promptForm.controls.prompt.value;
    this.data = { ...this.data, content, aiProvider: this.selectProvider() };

    this.chatService.setChatAIProvider(this.data.aiProvider);
    this.setSelectedConversation();

    if (this.context) {
      this.data.context = this.context;
    }

    if (this.streaming) {
      this.streamTurn(content);
    } else {
      this.chatService.getPrompt(this.data, true).subscribe(
        (completion: any) => {
          this.conversations.push({ id: Date.now().toString(), query: content, response: completion?.chat });
          this.selectedConversationId = completion.couchDBResponse.id;
          this.postSubmit(content);
        },
        (error: HttpErrorResponse) => {
          const message = error.error?.message || error.message;
          this.conversations.push({ id: Date.now().toString(), query: content, response: 'Error: ' + message, error: true });
          this.spinnerOn = true;
          this.isSubmitting = false;
          this.clearPrompt(content);
        }
      );
    }
  }

  focusInput() {
    this.chatInput?.nativeElement.focus();
  }
}
