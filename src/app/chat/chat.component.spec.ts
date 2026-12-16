import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject, EMPTY, of, ReplaySubject } from 'rxjs';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { AIProvider, ProviderName } from './chat.model';
import { ChatComponent } from './chat.component';

describe('ChatComponent provider picking', () => {
  let toggled: ReplaySubject<ProviderName>;
  let current: BehaviorSubject<AIProvider>;

  const openChat = () => {
    const component = TestBed.createComponent(ChatComponent).componentInstance;
    component.ngOnInit();
    return component;
  };

  beforeEach(() => {
    toggled = new ReplaySubject<ProviderName>(1);
    current = new BehaviorSubject<AIProvider>(undefined);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AiChatService,
          useValue: {
            toggleAIService$: toggled,
            currentChatAIProvider$: current,
            selectedConversationId$: of(null),
            newChatSelected$: EMPTY,
            listAIProviders: () => of([ { name: 'openai' }, { name: 'deepseek' } ]),
            toggleAIServiceSignal: (name: ProviderName) => toggled.next(name)
          }
        },
        { provide: ActivatedRoute, useValue: {} },
        { provide: Router, useValue: {} }
      ]
    });
    TestBed.overrideComponent(ChatComponent, { set: { template: '', imports: [] } });
  });

  it('keeps a provider picked but not sent when chat is opened again', () => {
    const first = openChat();
    expect(first.activeService).toBe('openai');
    first.activeService = 'deepseek';
    first.toggleAIService();
    first.ngOnDestroy();

    expect(toggled.observed).toBe(false);
    expect(current.observed).toBe(false);
    expect(openChat().activeService).toBe('deepseek');
  });

  it('keeps the current provider when an opened conversation used one that is not configured', () => {
    const component = openChat();

    current.next({ name: 'gemini' });

    expect(component.activeService).toBe('openai');
  });

  it('picks the first provider when the remembered one is not configured', () => {
    toggled.next('gemini');

    expect(openChat().activeService).toBe('openai');
  });
});
