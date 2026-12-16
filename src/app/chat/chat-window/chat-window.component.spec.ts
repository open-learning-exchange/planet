import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER, Observable, of, Subject, throwError } from 'rxjs';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { ChatStreamMessage, Conversation, SelectedConversation } from '../chat.model';
import { ChatWindowComponent } from './chat-window.component';

describe('ChatWindowComponent streaming', () => {
  let stream: Subject<ChatStreamMessage>;
  let selectedConversation: BehaviorSubject<SelectedConversation | null>;
  let sendConversationSaved: ReturnType<typeof vi.fn>;
  let showAlert: ReturnType<typeof vi.fn>;
  let conversation$: Observable<Partial<Conversation>>;
  let sent: any;

  const select = (_id: string) => selectedConversation.next({ _id, title: `Chat ${_id}` });

  beforeEach(() => {
    conversation$ = of({ conversations: [ { id: 'b1', query: 'Earlier question', response: 'Earlier answer' } ] });
  });

  const sendTurn = (openConversation?: string, pickedProvider?: string) => {
    stream = new Subject<ChatStreamMessage>();
    selectedConversation = new BehaviorSubject<SelectedConversation | null>(null);
    sendConversationSaved = vi.fn();
    showAlert = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AiChatService,
          useValue: {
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
    component.promptForm.controls.prompt.setValue('Hi');
    component.submitPrompt();
    stream.next({ type: 'partial', response: 'Hel' });
    return component;
  };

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

  it('keeps the model\'s thinking apart from the reply, headed by its latest step', () => {
    const component = sendTurn();

    stream.next({ type: 'thinking', text: '**Weigh' });
    stream.next({ type: 'thinking', text: 'ing**\n\nThe options are' });

    expect(component.conversations).toEqual([
      expect.objectContaining({ response: 'Hel', thinking: 'Weighing\n\nThe options are', thinkingStep: 'Weighing' })
    ]);
  });

  it('keeps the thinking once the reply starts, and stops it being live when the stream ends', () => {
    const component = sendTurn();

    stream.next({ type: 'thinking', text: 'Weighing.' });
    expect(component.conversations[0].thinkingLive).toBe(true);
    stream.next({ type: 'partial', response: 'lo' });
    expect(component.conversations).toEqual([ expect.objectContaining({ thinking: 'Weighing.', thinkingLive: false }) ]);

    stream.next({ type: 'thinking', text: ' Again.' });
    component.ngOnDestroy();
    expect(component.conversations[0].thinkingLive).toBe(false);
  });

  it('heads thinking without step titles by its last finished sentence, inline bold included', () => {
    const component = sendTurn();

    stream.next({ type: 'thinking', text: 'Try b = 1.\nThen **b** = 2. Check a' });

    expect(component.conversations).toEqual([ expect.objectContaining({ thinkingStep: 'Then b = 2.' }) ]);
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
