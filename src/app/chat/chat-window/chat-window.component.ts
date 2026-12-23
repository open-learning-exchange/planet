import {
  Component, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, ChangeDetectorRef, Input, afterNextRender
} from '@angular/core';
import { NonNullableFormBuilder, FormGroup, FormGroupDirective, FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { EMPTY, Subject, Subscription } from 'rxjs';
import { catchError, filter, finalize, map, takeUntil } from 'rxjs/operators';
import { NgClass } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { MatFormField, MatLabel, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { trackByIdVal } from '@shared/tables/table.helpers';
import { StateService } from '@shared/state.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { SubmitDirective } from '@shared/dialogs/submit.directive';

import { CustomValidators } from '../../validators/custom-validators';
import { ConversationForm, AIProvider, Message, SharedChatCopy } from '../chat.model';

type PromptFormGroup = FormGroup<{ prompt: FormControl<string> }>;

const BOTTOM_TOLERANCE = 10;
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
    CdkTextareaAutosize,
    MatIconButton,
    MatSuffix,
    MatTooltip,
    SubmitDirective,
    MatIcon
  ]
})
export class ChatWindowComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() context: any;
  @Input() isEditing: boolean;
  @Input() teamId?: string;
  @Input() conversations: any[] | null = null;
  @ViewChild('chatInput') chatInput: ElementRef;
  @ViewChild('chat') chatContainer: ElementRef<HTMLElement>;
  @ViewChild('messages') messageList: ElementRef<HTMLElement>;
  @ViewChild('submitButton', { read: ElementRef }) submitButton: ElementRef<HTMLButtonElement>;
  @ViewChild(FormGroupDirective) promptFormDirective: FormGroupDirective;
  private onDestroy$ = new Subject<void>();
  private turnSubscription?: Subscription;
  private fetchSubscription?: Subscription;
  private reloadSubscription?: Subscription;
  private messageObserver?: ResizeObserver;
  private lastScrollHeight = 0;
  private lastClientHeight = 0;
  private jumpToLatest = true;
  spinnerOn = true;
  isSubmitting = false;
  streaming: boolean;
  disabled = false;
  clearChat = true;
  provider: AIProvider;
  fallbackConversation: any[] = [];
  selectedConversationId: string | null = null;
  shareId?: string;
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
    private stateService: StateService,
    private userService: UserService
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

  ngAfterViewInit() {
    this.messageObserver = new ResizeObserver(() => this.followMessages());
    this.messageObserver.observe(this.messageList.nativeElement);
    this.messageObserver.observe(this.chatContainer.nativeElement);
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
    this.turnSubscription?.unsubscribe();
    this.messageObserver?.disconnect();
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
        this.shareId = undefined;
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

  continueShare({ shareId, turns }: SharedChatCopy) {
    this.shareId = shareId;
    this.conversations = turns.map((turn, index) => ({ id: `shared-${index}`, ...turn }));
  }

  resetConversation() {
    this.stopStreaming();
    this.fetchSubscription?.unsubscribe();
    this.conversations = [];
    this.selectedConversationId = null;
    this.shareId = undefined;
  }

  createForm() {
    this.promptForm = this.fb.group({
      prompt: this.fb.control('', { validators: [ CustomValidators.required ] }),
    });
  }

  fetchConversation(id: string) {
    this.fetchSubscription?.unsubscribe();
    this.fetchSubscription = this.chatService.getConversation(id).pipe(takeUntil(this.onDestroy$)).subscribe({
      next: (conversation) => {
        this.jumpToLatest = true;
        this.conversations = conversation.conversations;
      },
      error: () => {
        this.conversations = [];
        this.selectedConversationId = null;
        this.planetMessageService.showAlert($localize`This conversation could not be loaded.`);
      }
    });
  }

  reloadTurns(id: string) {
    this.reloadSubscription = this.chatService.getConversation(id).pipe(
      catchError(() => EMPTY), takeUntil(this.onDestroy$)
    ).subscribe(({ conversations }) => {
      this.conversations = conversations.map((saved) => ({
        ...this.conversations.find(({ query, response }) => query === saved.query && response === saved.response),
        ...saved
      }));
    });
  }

  followMessages() {
    const container = this.chatContainer.nativeElement;
    const wasAtBottom = this.lastScrollHeight - container.scrollTop - this.lastClientHeight < BOTTOM_TOLERANCE;
    if (this.jumpToLatest || wasAtBottom) {
      container.scrollTop = container.scrollHeight;
    }
    this.jumpToLatest = false;
    this.lastScrollHeight = container.scrollHeight;
    this.lastClientHeight = container.clientHeight;
  }

  setSelectedConversation(): void {
    delete this.data._id;
    delete this.data.shareId;
    if (this.selectedConversationId) {
      this.data = { ...this.data, _id: this.selectedConversationId };
    } else if (this.shareId) {
      this.data = { ...this.data, shareId: this.shareId };
    }
  }

  stopStreaming() {
    this.turnSubscription?.unsubscribe();
    this.reloadSubscription?.unsubscribe();
    this.spinnerOn = true;
    this.isSubmitting = false;
  }

  streamTurn(turn: Message & {
    error: boolean; thinking?: string; thinkingStep?: string; thinkingTime?: string; thinkingLive?: boolean;
  }) {
    const sentAt = Date.now();
    let reasoning = '';
    this.turnSubscription = this.chatService.streamPrompt(this.data).pipe(
      finalize(() => turn.thinkingLive = false)
    ).subscribe({
      next: (message) => {
        if (message.type === 'final') {
          turn.citations = message.citations;
          turn.truncated = message.truncated;
          this.selectedConversationId = message.couchDBResponse.id;
          this.postSubmit();
        } else if (message.type === 'thinking') {
          this.spinnerOn = false;
          reasoning = (reasoning + message.text).slice(-THINKING_TAIL_LENGTH);
          turn.thinking = reasoning.replace(/\*\*/g, '');
          turn.thinkingStep = thinkingStep(reasoning);
          turn.thinkingTime = elapsedTime(sentAt);
          turn.thinkingLive = true;
        } else {
          this.spinnerOn = false;
          if (turn.thinkingLive) {
            turn.thinkingTime = elapsedTime(sentAt);
            turn.thinkingLive = false;
          }
          turn.response += message.response;
        }
      },
      error: (error: Error) => {
        turn.response = `${turn.response}\n\nError: ${error.message}`.trim();
        turn.error = true;
        this.spinnerOn = true;
        this.isSubmitting = false;
      }
    });
  }

  postSubmit() {
    this.spinnerOn = true;
    this.isSubmitting = false;
    if (this.data.shareId || this.teamId) {
      this.shareId = undefined;
      this.reloadTurns(this.selectedConversationId);
    }
    this.chatService.sendConversationSaved(this.selectedConversationId);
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
    this.jumpToLatest = true;
    this.reloadSubscription?.unsubscribe();
    const content = this.promptForm.controls.prompt.value;
    this.data = { ...this.data, content, aiProvider: this.selectProvider() };
    const turn: Message & { error: boolean } = {
      id: Date.now().toString(), query: content, response: '', error: false, ...(this.teamId && { user: this.userService.get().name })
    };
    this.conversations.push(turn);
    this.promptFormDirective.resetForm();

    this.chatService.setChatAIProvider(this.data.aiProvider);
    this.setSelectedConversation();

    if (this.teamId) {
      this.data.teamId = this.teamId;
    }

    if (this.context) {
      this.data.context = this.context;
    }

    if (this.streaming) {
      this.streamTurn(turn);
    } else {
      this.turnSubscription = this.chatService.getPrompt(this.data, true).subscribe(
        (completion: any) => {
          turn.response = completion?.chat;
          turn.citations = completion?.citations;
          turn.truncated = completion?.truncated;
          this.selectedConversationId = completion.couchDBResponse.id;
          this.postSubmit();
        },
        (error: HttpErrorResponse) => {
          const message = error.error?.message || error.message;
          turn.response = 'Error: ' + message;
          turn.error = true;
          this.spinnerOn = true;
          this.isSubmitting = false;
        }
      );
    }
  }

  focusInput() {
    this.chatInput?.nativeElement.focus();
  }
}
