import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, defer, Observable, ReplaySubject, Subject, Subscription } from 'rxjs';
import { filter, map } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import {
  AIServiceStatus, AIProvider, ChatShare, ChatStreamMessage, Conversation, ConversationChange, ProviderDiscovery, ProviderName,
  SelectedConversation, SharedChat, SharedChatCopy
} from '../../chat/chat.model';

@Injectable({
  providedIn: 'root'
}) export class AiChatService {
  private baseUrl = `${environment.gatewayAddress}/chat`;
  private conversationsUrl = `${this.baseUrl}/conversations`;

  private conversationSaved = new Subject<string>();
  private newChatSelected: Subject<void> = new Subject<void>();
  private sharedChatContinued = new Subject<SharedChatCopy>();
  private toggleAIService = new ReplaySubject<ProviderName>(1);
  private selectedConversationIdSubject = new BehaviorSubject<SelectedConversation | null>(null);
  private providerDiscovery = new BehaviorSubject<ProviderDiscovery>({ state: 'loading' });
  private discoveryRequest: Subscription;
  private currentChatAIProvider = new BehaviorSubject<AIProvider>(undefined);

  conversationSaved$ = this.conversationSaved.asObservable();
  newChatSelected$ = this.newChatSelected.asObservable();
  sharedChatContinued$ = this.sharedChatContinued.asObservable();
  toggleAIService$: Observable<ProviderName> = this.toggleAIService.asObservable();
  providerDiscovery$ = this.providerDiscovery.asObservable();
  selectedConversationId$: Observable<SelectedConversation | null> = this.selectedConversationIdSubject.asObservable();
  currentChatAIProvider$: Observable<AIProvider> = this.currentChatAIProvider.asObservable();

  constructor(
    private httpClient: HttpClient
  ) {
    this.refreshAIProviders();
  }

  refreshAIProviders() {
    this.providerDiscovery.next({ state: 'loading' });
    this.discoveryRequest?.unsubscribe();
    this.discoveryRequest = this.httpClient.get<{ providers: AIServiceStatus[] }>(`${this.baseUrl}/providers`).subscribe({
      next: ({ providers }) => this.providerDiscovery.next({ state: 'loaded', providers }),
      error: () => this.providerDiscovery.next({ state: 'failed' })
    });
  }

  listAIProviders(): Observable<Array<AIProvider>> {
    return defer(() => {
      if (this.providerDiscovery.value.state === 'failed') {
        this.refreshAIProviders();
      }
      return this.providerDiscovery$;
    }).pipe(
      filter((discovery) => discovery.state !== 'loading'),
      map((discovery) => discovery.state === 'loaded' ? discovery.providers.filter(({ configured }) => configured) : [])
    );
  }

  getPrompt(data: object, save: boolean): Observable<any> {
    return this.httpClient.post(this.baseUrl, {
      data,
      save,
    }, { withCredentials: true });
  }

  streamPrompt(data: object): Observable<ChatStreamMessage> {
    return new Observable<ChatStreamMessage>((subscriber) => {
      const socket = new WebSocket(this.baseUrl.replace(/^http/, 'ws'));
      socket.onopen = () => socket.send(JSON.stringify(data));
      socket.onmessage = (event) => {
        const message: ChatStreamMessage | { type: 'error', error: string } = JSON.parse(event.data);
        if (message.type === 'error') {
          subscriber.error(new Error(message.error));
          return;
        }
        subscriber.next(message);
        if (message.type === 'final') {
          subscriber.complete();
        }
      };
      socket.onclose = () => subscriber.error(new Error($localize`The AI service cannot be reached`));
      return () => socket.close();
    });
  }

  listConversations(): Observable<Conversation[]> {
    return this.httpClient.get<Conversation[]>(this.conversationsUrl, { withCredentials: true });
  }

  getConversation(id: string): Observable<Conversation> {
    return this.httpClient.get<Conversation>(`${this.conversationsUrl}/${id}`, { withCredentials: true });
  }

  updateConversation(id: string, change: ConversationChange): Observable<Conversation> {
    return this.httpClient.patch<Conversation>(`${this.conversationsUrl}/${id}`, change, { withCredentials: true });
  }

  shareConversation(id: string, share: { audience: 'community' } | { audience: 'team', teamId: string }, live: boolean) {
    return this.httpClient.post<ChatShare>(`${this.conversationsUrl}/${id}/shares`, { ...share, live }, { withCredentials: true });
  }

  stopSharing(shareId: string) {
    return this.httpClient.delete<void>(`${this.baseUrl}/shares/${encodeURIComponent(shareId)}`, { withCredentials: true });
  }

  getSharedChat(shareId: string): Observable<SharedChat> {
    return this.httpClient.get<SharedChat>(`${this.baseUrl}/shares/${encodeURIComponent(shareId)}`, { withCredentials: true });
  }

  sharePreviews(shareIds: string[]): Observable<Record<string, SharedChat>> {
    return this.httpClient.get<Record<string, SharedChat>>(
      `${this.baseUrl}/shares`, { params: { ids: shareIds.join(',') }, withCredentials: true }
    );
  }

  sendConversationSaved(id: string) {
    this.conversationSaved.next(id);
  }

  sendNewChatSelectedSignal() {
    this.newChatSelected.next();
  }

  continueSharedChat(copy: SharedChatCopy) {
    this.sharedChatContinued.next(copy);
  }

  toggleAIServiceSignal(aiService: ProviderName) {
    this.toggleAIService.next(aiService);
  }

  setChatAIProvider(aiProvider: AIProvider) {
    this.currentChatAIProvider.next(aiProvider);
  }

  getChatAIProvider(): AIProvider {
    return this.currentChatAIProvider.getValue();
  }

  setSelectedConversationId(conversation: SelectedConversation) {
    this.selectedConversationIdSubject.next(conversation);
  }
}
