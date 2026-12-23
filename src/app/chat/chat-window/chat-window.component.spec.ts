import { ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroupDirective } from '@angular/forms';
import { BehaviorSubject, NEVER, Observable, of, Subject, throwError } from 'rxjs';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { UserService } from '@shared/auth/user.service';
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
  let completion: Subject<any>;

  const select = (_id: string) => selectedConversation.next({ _id, title: `Chat ${_id}` });

  beforeEach(() => {
    conversation$ = of({ conversations: [ { id: 'b1', query: 'Earlier question', response: 'Earlier answer' } ] });
  });

  const sendTurn = (openConversation?: string, pickedProvider?: string, copy?: SharedChatCopy, teamId?: string) => {
    stream = new Subject<ChatStreamMessage>();
    completion = new Subject<any>();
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
              return completion;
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
        { provide: UserService, useValue: { get: () => ({ name: 'amara' }) } },
        { provide: PlanetMessageService, useValue: { showAlert } }
      ]
    });
    TestBed.overrideComponent(ChatWindowComponent, { set: { template: '', imports: [] } });
    const component = TestBed.createComponent(ChatWindowComponent).componentInstance;
    component.teamId = teamId;
    component.ngOnInit();
    component.promptFormDirective = new FormGroupDirective([], []);
    component.promptFormDirective.form = component.promptForm;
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

  it('keeps the reply on screen and continues the saved copy when it fails to reload', () => {
    conversation$ = throwError(() => new Error('Not found'));
    const component = sendTurn(undefined, undefined, { shareId: 'share-1', turns: [] });
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });

    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();

    expect(sent.shareId).toBeUndefined();
    expect(sent._id).toBe('c');
    expect(component.conversations.map(({ query }) => query)).toEqual([ 'Hi', 'Next question' ]);
  });

  it('still opens the selected chat when a message is sent before it loads', () => {
    const component = sendTurn();
    const slow = new Subject<Partial<Conversation>>();
    conversation$ = slow;
    select('b');
    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();

    slow.next({ conversations: [ { id: 'b1', query: 'B question', response: 'B answer' } ] });

    expect(sent._id).toBe('b');
    expect(component.conversations).toEqual([ { id: 'b1', query: 'B question', response: 'B answer' } ]);
  });

  it('names the sender in a team chat and shows teammates\' newer turns once the reply is saved', () => {
    const component = sendTurn(undefined, undefined, undefined, 'team-1');

    expect(sent).toEqual(expect.objectContaining({ teamId: 'team-1' }));
    expect(component.conversations).toEqual([ expect.objectContaining({ query: 'Hi', user: 'amara' }) ]);

    const saved = [
      { id: '1', user: 'brian', query: 'Hey', response: 'Hello' },
      { id: '2', user: 'amara', query: 'Hi', response: 'Hello' }
    ];
    conversation$ = of({ conversations: saved });
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '2-b' } });

    expect(component.conversations).toEqual(saved);
  });

  it('keeps a message sent while the saved team chat is still reloading', () => {
    const component = sendTurn(undefined, undefined, undefined, 'team-1');
    const slow = new Subject<Partial<Conversation>>();
    conversation$ = slow;
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '2-b' } });

    component.promptForm.controls.prompt.setValue('Next question');
    component.submitPrompt();
    slow.next({ conversations: [] });

    expect(component.conversations.map(({ query }) => query)).toEqual([ 'Hi', 'Next question' ]);
  });

  it('drops a pending reply when a new chat starts, so it can\'t pull the window back', () => {
    const component = sendTurn();
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });
    component.streaming = false;
    component.promptForm.controls.prompt.setValue('Slow question');
    component.submitPrompt();

    component.resetConversation();
    completion.next({ chat: 'Late answer', couchDBResponse: { id: 'c', rev: '2-b' } });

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

  it('clears the prompt on send, keeps a draft typed during the reply and tells the sidebar which conversation was saved', () => {
    const component = sendTurn();
    expect(component.promptForm.controls.prompt.value).toBe('');

    component.promptForm.controls.prompt.setValue('Next question');
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });

    expect(component.promptForm.controls.prompt.value).toBe('Next question');
    expect(sendConversationSaved).toHaveBeenCalledWith('c');
  });

  it('shows the question at once without streaming, and fills the reply in under it', () => {
    const component = sendTurn();
    stream.next({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c', rev: '1-a' } });
    component.streaming = false;

    component.promptForm.controls.prompt.setValue('Again');
    component.submitPrompt();
    expect(component.conversations[1]).toEqual(expect.objectContaining({ query: 'Again', response: '' }));

    completion.next({ chat: 'Answer', couchDBResponse: { id: 'c', rev: '2-b' } });
    expect(component.conversations[1]).toEqual(expect.objectContaining({ query: 'Again', response: 'Answer', error: false }));
  });

  it('marks a reply the AI cut off, streamed or not', () => {
    const component = sendTurn();
    stream.next({ type: 'final', completionText: 'Hel', truncated: true, couchDBResponse: { id: 'c', rev: '1-a' } });
    component.streaming = false;
    component.promptForm.controls.prompt.setValue('Again');
    component.submitPrompt();
    completion.next({ chat: 'Ans', truncated: true, couchDBResponse: { id: 'c', rev: '2-b' } });

    expect(component.conversations.map(({ truncated }) => truncated)).toEqual([ true, true ]);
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

  const scroller = (component: ChatWindowComponent) => {
    let top = 0;
    const container = {
      clientHeight: 300,
      scrollHeight: 1000,
      get scrollTop() {
        return top;
      },
      set scrollTop(value: number) {
        top = Math.min(value, this.scrollHeight - this.clientHeight);
      }
    };
    component.chatContainer = new ElementRef(container as unknown as HTMLElement);
    const grow = (height: number) => {
      container.scrollHeight = height;
      component.followMessages();
    };
    return { container, grow };
  };

  it('follows a growing reply only while the reader is at the bottom', () => {
    const component = sendTurn();
    const { container, grow } = scroller(component);

    grow(1000);
    grow(1060);
    expect(container.scrollTop).toBe(760);

    container.scrollTop = 600;
    grow(1120);
    expect(container.scrollTop).toBe(600);

    container.scrollTop = 820;
    grow(1180);
    expect(container.scrollTop).toBe(880);
  });

  it('keeps the thinking and the reader\'s place when a team chat reloads after its reply', () => {
    const component = sendTurn(undefined, undefined, undefined, 'team-1');
    const { container, grow } = scroller(component);
    grow(1000);
    container.scrollTop = 100;
    stream.next({ type: 'thinking', text: 'Weighing.' });
    conversation$ = of({ conversations: [ { id: '1', user: 'amara', query: 'Hi', response: 'Hel' } ] });
    stream.next({ type: 'final', completionText: 'Hel', couchDBResponse: { id: 'c', rev: '1-a' } });
    grow(1200);

    expect(component.conversations).toEqual([ expect.objectContaining({ id: '1', thinking: 'Weighing.' }) ]);
    expect(container.scrollTop).toBe(100);
  });

  it('keeps the latest message in view when the prompt box grows under it', () => {
    const component = sendTurn();
    const { container, grow } = scroller(component);
    grow(1000);

    container.clientHeight = 200;
    component.followMessages();

    expect(container.scrollTop).toBe(800);
  });

  it('jumps to the latest message when a conversation opens or a question is sent, wherever the reader was', () => {
    const component = sendTurn();
    const { container, grow } = scroller(component);
    grow(1000);

    container.scrollTop = 0;
    select('b');
    grow(2000);
    expect(container.scrollTop).toBe(1700);

    container.scrollTop = 0;
    component.promptForm.controls.prompt.setValue('Again');
    component.submitPrompt();
    grow(2100);
    expect(container.scrollTop).toBe(1800);
  });
});
