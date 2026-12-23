import { Component, Input, OnInit, OnDestroy, TemplateRef, ViewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { NonNullableFormBuilder, FormGroup, FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { EMPTY, Subject } from 'rxjs';
import { catchError, filter, finalize, startWith, switchMap, takeUntil } from 'rxjs/operators';
import { MatDrawerContainer, MatDrawer } from '@angular/material/sidenav';
import { MatButton, MatMiniFabButton, MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatTooltip } from '@angular/material/tooltip';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DeviceInfoService, DeviceType } from '@shared/ui/device-info.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { SearchService } from '@shared/search/search.service';
import { fuzzyWordMatch } from '@shared/search/fuzzy-search';
import { SearchFieldComponent } from '@shared/search/search-field.component';
import { trackById } from '@shared/tables/table.helpers';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';

import { Conversation, ConversationChange, AIProvider } from '../chat.model';
import { ChatShareDialogComponent } from '../chat-share-dialog.component';
import { ChatWindowComponent } from '../chat-window/chat-window.component';
import { CustomValidators } from '../../validators/custom-validators';

interface TitleForm {
  title: FormControl<string>;
}

@Component({
  selector: 'planet-chat-sidebar',
  templateUrl: './chat-sidebar.component.html',
  styleUrls: ['./chat-sidebar.scss'],
  imports: [
    NgTemplateOutlet,
    MatDrawerContainer,
    MatDrawer,
    MatButton,
    MatIcon,
    MatMiniFabButton,
    MatFormField,
    MatInput,
    SearchFieldComponent,
    FormsModule,
    MatIconButton,
    MatTooltip,
    MatCheckbox,
    MatButtonToggleGroup,
    MatButtonToggle,
    ReactiveFormsModule,
    MatError,
    FormErrorMessagesComponent,
    PlanetLoadingSpinnerComponent,
    TruncateTextPipe,
    ChatWindowComponent,
    RouterOutlet
  ]
})
export class ChatSidebarComponent implements OnInit, OnDestroy {
  @Input() teamId?: string;
  @Input() providerPicker?: TemplateRef<void>;
  @ViewChild(ChatWindowComponent) chatWindow: ChatWindowComponent;
  readonly dbName = 'chat_history';
  private onDestroy$ = new Subject<void>();
  #titleSearch = '';
  get titleSearch(): string {
    return this.#titleSearch.trim();
  }
  set titleSearch(value: string) {
    this.#titleSearch = value;
    this.recordSearch();
    this.filterConversations();
  }
  conversations: Conversation[] = [];
  filteredConversations: Conversation[] = [];
  selectedConversation: Conversation | null = null;
  isEditing = false;
  provider?: AIProvider;
  fullTextSearch = false;
  searchType: 'questions' | 'responses' | null = null;
  readonly deviceType = this.deviceInfoService.deviceType;
  readonly isMobile = this.deviceInfoService.isMobile;
  deviceTypes: typeof DeviceType = DeviceType;
  titleForm: Record<string, FormGroup<TitleForm>> = {};
  trackByFn = trackById;
  isLoading = true;
  readingShare = false;

  constructor(
    private chatService: AiChatService,
    private deviceInfoService: DeviceInfoService,
    private dialog: MatDialog,
    private dialogsLoadingService: DialogsLoadingService,
    private formBuilder: NonNullableFormBuilder,
    private planetMessageService: PlanetMessageService,
    private searchService: SearchService,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  ngOnInit() {
    this.titleSearch = '';
    this.getChatHistory();
    this.subscribeToSavedConversations();
    this.subscribeToAIService();
    this.chatService.sharedChatContinued$.pipe(takeUntil(this.onDestroy$)).subscribe((copy) => {
      this.newChat();
      this.chatWindow.continueShare(copy);
    });
    this.router.events.pipe(filter(event => event instanceof NavigationEnd), startWith(null), takeUntil(this.onDestroy$))
      .subscribe(() => this.readingShare = !!this.route.firstChild);
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
    this.recordSearch(true);
  }

  subscribeToSavedConversations() {
    this.chatService.conversationSaved$
      .pipe(
        switchMap((id) => this.chatService.getConversation(id).pipe(catchError(() => EMPTY))),
        // A course chat's reply can land after the member has moved to /chat
        filter((saved) => !saved.context),
        takeUntil(this.onDestroy$)
      )
      .subscribe((saved) => {
        this.conversations = [ saved, ...this.conversations.filter(({ _id }) => _id !== saved._id) ];
        this.titleForm[saved._id] ??= this.buildTitleForm(saved);
        if (this.chatWindow.selectedConversationId === saved._id) {
          this.selectedConversation = saved;
          this.chatService.setSelectedConversationId({ _id: saved._id, title: saved.title });
        }
        this.filterConversations();
      });
  }

  subscribeToAIService() {
    this.chatService.toggleAIService$
      .pipe(takeUntil(this.onDestroy$))
      .subscribe((aiService => {
        this.provider = {
          name: aiService
        };
        this.hasProviderChanged();
      }));
  }

  newChat() {
    this.leaveShare();
    this.chatService.sendNewChatSelectedSignal();
    this.chatService.setChatAIProvider(undefined);
    this.selectedConversation = null;
  }

  hasProviderChanged() {
    const currentProvider = this.chatService.getChatAIProvider();
    if (!currentProvider) {
      // That means it's a brand-new chat
      return;
    }
    if (currentProvider.name === this.provider.name) {
      // That means the same model is still being used
      return;
    }
    this.newChat();
  }

  toggleEditTitle() {
    this.isEditing = !this.isEditing;
  }

  cancelEditTitle(conversation: Conversation) {
    this.titleForm[conversation._id].controls.title.setValue(conversation.title ?? '');
    this.isEditing = false;
  }

  updateConversation(conversation: Conversation, change: ConversationChange) {
    this.dialogsLoadingService.start();
    this.chatService.updateConversation(conversation._id, change).pipe(
      finalize(() => this.dialogsLoadingService.stop()), takeUntil(this.onDestroy$)
    ).subscribe({
      next: (updated) => {
        Object.assign(conversation, updated);
        if (this.selectedConversation?._id === updated._id) {
          this.chatService.setSelectedConversationId({ _id: updated._id, title: updated.title });
        }
        this.isEditing = false;
      },
      error: () => this.planetMessageService.showAlert($localize`The conversation could not be updated.`)
    });
  }

  submitTitle(conversation: Conversation) {
    const formGroup = this.titleForm[conversation._id];
    if (!formGroup) {
      return;
    }
    if (formGroup.valid) {
      const title = formGroup.controls.title.value;
      this.updateConversation(conversation, { title });
    }
  }

  initializeFormGroups() {
    this.conversations.forEach((conversation: Conversation) => {
      this.titleForm[conversation._id] = this.buildTitleForm(conversation);
    });
  }

  buildTitleForm(conversation: Conversation): FormGroup<TitleForm> {
    return this.formBuilder.group({
      title: this.formBuilder.control(conversation.title ?? '', { validators: [ CustomValidators.required ] })
    });
  }

  getChatHistory() {
    this.isLoading = true;
    this.chatService
      .listConversations(this.teamId)
      .subscribe(
        (conversations: Conversation[]) => {
          this.conversations = conversations
            .filter((conversation) => !conversation?.context)
            .sort((a, b) => {
              const dateA = a.updatedDate || a.createdDate;
              const dateB = b.updatedDate || b.createdDate;

              return dateB - dateA;
            });
          this.filterConversations();
          this.initializeFormGroups();
          this.isLoading = false;
        },
        (error) => {
          this.isLoading = false;
        }
      );
  }

  private leaveShare() {
    if (this.readingShare) {
      this.router.navigate([ '/chat' ]);
    }
  }

  selectConversation(conversation: Conversation) {
    this.leaveShare();
    if (this.selectedConversation?._id !== conversation?._id) {
      this.isEditing = false;
    }
    this.selectedConversation = conversation;
    if (this.selectedConversation?.aiProvider) {
      const aiProvider: AIProvider = {
        name: this.selectedConversation.aiProvider,
      };
      this.chatService.setChatAIProvider(aiProvider);
    } else {
      this.chatService.setChatAIProvider(undefined);
    }
    this.chatService.setSelectedConversationId({ _id: conversation._id, title: conversation.title });
  }

  onSearchChange(searchValue: string) {
    this.titleSearch = searchValue;
  }

  resetFilter() {
    this.titleSearch = '';
    this.searchType = null;
  }

  recordSearch(complete = false) {
    this.searchService.recordSearch({
      type: this.dbName,
      filter: { title: this.titleSearch }
    }, complete);
  }

  toggleSearchType() {
    this.fullTextSearch = !this.fullTextSearch;
    this.filterConversations();
  }

  matchesSearchTerm(value: string, searchTerm: string): boolean {
    return value?.toLowerCase().includes(searchTerm.toLowerCase());
  }

  filterByTitle(conversation: Conversation): boolean {
    return fuzzyWordMatch(this.titleSearch, conversation.title ?? '');
  }

  filterByFullText(conversation: Conversation): boolean {
    return conversation.conversations.some(chat => {
      const queryMatch = this.matchesSearchTerm(chat.query, this.titleSearch);
      const responseMatch = this.matchesSearchTerm(chat.response, this.titleSearch);
      if (this.searchType === 'questions') {
        return queryMatch;
      } else if (this.searchType === 'responses') {
        return responseMatch;
      } else {
        return queryMatch || responseMatch;
      }
    });
  }

  filterConversations() {
    if (this.titleSearch === '') {
      this.filteredConversations = [ ...this.conversations ];
      return;
    }
    this.filteredConversations = this.conversations.filter(conversation => {
      if (this.fullTextSearch) {
        return this.filterByFullText(conversation);
      }
      return this.filterByTitle(conversation);
    });
  }

  openShareDialog(conversation) {
    this.dialog.open(ChatShareDialogComponent, {
      width: '50vw',
      panelClass: 'fit-screen-dialog',
      maxHeight: '90vh',
      data: { conversation }
    });
  }
}
