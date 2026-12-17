import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER, Observable, of, Subject, throwError } from 'rxjs';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { ChatStreamMessage, Conversation, SelectedConversation, SharedChatCopy } from '../chat.model';
import { ChatWindowComponent } from './chat-window.component';

describe('ChatWindowComponent streaming', () => {
  let stream: Subject<ChatStreamMessage>;
  let selectedConversation: BehaviorSubject<SelectedConversation | null>;
  let sendConversationSaved: ReturnType<typeof vi.fn>;
  let showAlert: ReturnType<typeof vi.fn>;
  let conversation$: Observable<Partial<Conversation>>;
  let sent: any;
  let httpReply: Subject<any>;

  const select = (_id: string) => selectedConversation.next({ _id, title: `Chat ${_id}` });

  beforeEach(() => {
    conversation$ = of({ conversations: [ { id: 'b1', query: 'Earlier question', response: 'Earlier answer' } ] });
  });

  const sendTurn = (openConversation?: string, pickedProvider?: string, copy?: SharedChatCopy) => {
    stream = new Subject<ChatStreamMessage>();
    selectedConversation = new BehaviorSubject<SelectedConversation | null>(null);
    sendConversationSaved = vi.fn();
    showAlert = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AiChatService,
          useValue: {
            getPrompt: (data: object) => {
              sent = data;
              return httpReply;
            },
            streamPrompt: (data: object) => {
              sent = data;
              return stream;
            },
            selectedConversationId$: selectedConversation,
            newChatSelected$: NEVER,
            toggleAIService$: pickedProvider ? of(pickedProvider) : NEVER,
            listAIProviders: () => of([ { name: 'openai' } ]),
            setChatAIProvider: () => {},
            sendConversationSaved,
            getConversation: () => conversation$
          }
        },
        { provide: StateService, useValue: { configuration: { streaming: true } } },
        { provide: PlanetMessageService, useValue: { showAlert } }
      ]
    });
    TestBed.overrideComponent(ChatWindowComponent, { set: { template: '', imports: [] } });
    const component = TestBed.createComponent(ChatWindowComponent).componentInstance;
    component.ngOnInit();
    vi.spyOn(component, 'scrollTo').mockImplementation(() => {});
    if (openConversation) {
      select(openConversation);
    }
    if (copy) {
      component.continueShare(copy);
    }
    component.promptForm.controls.prompt.setValue('Hi');
    component.submitPrompt();
    stream.next({ type: 'partial', response: 'Hel' });
    return component;
  };

  it('sends the share id with a copy\'s first message, then continues the saved conversation', () => {
    const turns = [ { query: 'Shared question', response: 'Shared answer' } ];
    const component = sendTurn(undefined, undefined, { shareId: 'share-1', turns });

    expect(sent).toEqual(expect.objectContaining({ shareId: 'share-1' }));
    expect(sent._id).toBeUndefined();
    expect(component.conversations[0]).toEqual(expect.objectContaining({ query: 'Shared question', response: 'Shared answer' }));

    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });
    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();

    expect(sent).toEqual(expect.objectContaining({ _id: 'c' }));
    expect(sent.shareId).toBeUndefined();
  });

  it('shows the copy as saved, with any turns added to a live share since it was opened', () => {
    const component = sendTurn(undefined, undefined, { shareId: 'share-1', turns: [] });

    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });

    expect(component.conversations).toEqual([ { id: 'b1', query: 'Earlier question', response: 'Earlier answer' } ]);
  });

  it('starts no second copy when the saved copy fails to reload', () => {
    conversation$ = throwError(() => new Error('Not found'));
    const component = sendTurn(undefined, undefined, { shareId: 'share-1', turns: [] });
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });

    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();

    expect(sent.shareId).toBeUndefined();
    expect(showAlert).toHaveBeenCalled();
  });

  it('drops a pending reply when a new chat starts, so it can\'t pull the window back', () => {
    const component = sendTurn();
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });
    component.streaming = false;
    httpReply = new Subject();
    component.promptForm.controls.prompt.setValue('Slow question');
    component.submitPrompt();

    component.resetConversation();
    httpReply.next({ chat: 'Late answer', couchDBResponse: { id: 'c', rev: '2-b' } });

    expect(component.selectedConversationId).toBeNull();
    expect(component.conversations).toEqual([]);
  });

  it('drops the copy when another conversation is selected before sending', () => {
    const component = sendTurn(undefined, undefined, { shareId: 'share-1', turns: [] });
    stream.error(new Error('AI provider failed'));

    select('b');
    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();

    expect(sent).toEqual(expect.objectContaining({ _id: 'b' }));
    expect(sent.shareId).toBeUndefined();
  });

  it('stops the streaming turn when another conversation is selected', () => {
    const component = sendTurn();

    select('b');
    stream.next({ type: 'partial', response: 'lo' });

    expect(stream.observed).toBe(false);
    expect(component.conversations).toEqual([ { id: 'b1', query: 'Earlier question', response: 'Earlier answer' } ]);
    expect(component.spinnerOn).toBe(true);
  });

  it('keeps streaming when the open conversation is selected again', () => {
    const component = sendTurn('b');

    select('b');
    stream.next({ type: 'partial', response: 'lo' });

    expect(stream.observed).toBe(true);
    expect(component.conversations[component.conversations.length - 1]).toEqual(
      expect.objectContaining({ query: 'Hi', response: 'Hello' })
    );
  });

  it('names the first configured provider when none was picked', () => {
    sendTurn();

    expect(sent.aiProvider).toEqual({ name: 'openai' });
  });

  it('sends the first configured provider when the picked one is no longer configured', () => {
    sendTurn(undefined, 'deepseek');

    expect(sent.aiProvider).toEqual({ name: 'openai' });
  });

  it('shows a stream error after the partial reply of the turn that sent it', () => {
    const component = sendTurn();

    stream.error(new Error('AI provider failed'));

    expect(component.conversations).toEqual([
      expect.objectContaining({ query: 'Hi', response: 'Hel\n\nError: AI provider failed', error: true })
    ]);
    expect(component.spinnerOn).toBe(true);
  });

  it('keeps a draft typed during the reply and tells the sidebar which conversation was saved', () => {
    const component = sendTurn();

    component.promptForm.controls.prompt.setValue('Next question');
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });

    expect(component.promptForm.controls.prompt.value).toBe('Next question');
    expect(sendConversationSaved).toHaveBeenCalledWith('c');
  });

  it('clears the window when a conversation fails to load, so selecting it again retries', () => {
    const component = sendTurn('b');
    conversation$ = throwError(() => new Error('Not found'));

    select('d');

    expect(component.conversations).toEqual([]);
    expect(component.selectedConversationId).toBeNull();
    expect(showAlert).toHaveBeenCalled();
  });

  it('ignores a slow load of a conversation already left', () => {
    const component = sendTurn();
    const slow = new Subject<Partial<Conversation>>();
    conversation$ = slow;
    select('a');
    conversation$ = of({ conversations: [ { id: 'b1', query: 'B question', response: 'B answer' } ] });
    select('b');

    slow.error(new Error('timeout'));

    expect(component.conversations).toEqual([ { id: 'b1', query: 'B question', response: 'B answer' } ]);
    expect(component.selectedConversationId).toBe('b');
    expect(showAlert).not.toHaveBeenCalled();
  });
});
