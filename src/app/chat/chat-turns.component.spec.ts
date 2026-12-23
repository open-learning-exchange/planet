import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { StateService } from '@shared/state.service';

import { ChatTurn } from './chat.model';
import { ChatTurnsComponent } from './chat-turns.component';

describe('ChatTurnsComponent', () => {
  const render = (turns: ChatTurn[]) => {
    TestBed.configureTestingModule({ providers: [ { provide: StateService, useValue: { configuration: {} } } ] });
    const fixture = TestBed.createComponent(ChatTurnsComponent);
    const show = (shown: ChatTurn[]) => {
      fixture.componentRef.setInput('turns', shown);
      fixture.detectChanges();
    };
    show(turns);
    const texts = (selector: string) =>
      [ ...fixture.nativeElement.querySelectorAll(selector) ].map((element: HTMLElement) => element.textContent.trim());
    return { fixture, show, texts };
  };

  it('draws turns without ids, as in older chats, without duplicate key warnings', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { show, texts } = render([ { query: 'Q1', response: 'A1' }, { query: 'Q2', response: 'A2' } ]);
    show([ { query: 'Q3', response: 'A3' }, { query: 'Q4', response: 'A4' }, { query: 'Q5', response: 'A5' } ]);

    expect(texts('.conversation-query')).toEqual([ 'Q3', 'Q4', 'Q5' ]);
    expect(texts('.conversation-response')).toEqual([ 'A3', 'A4', 'A5' ]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('shows no reply until there is text, and an error in place of a reply', () => {
    const { texts } = render([ { query: 'Q1', response: '' }, { query: 'Q2', response: 'Error: failed', error: true } ]);

    expect(texts('.conversation-response')).toEqual([]);
    expect(texts('.conversation-error')).toEqual([ 'Error: failed' ]);
  });

  it('notes a cut-off reply on its own turn only', () => {
    const { texts } = render([ { query: 'Q1', response: 'A1', truncated: true }, { query: 'Q2', response: 'A2' } ]);

    expect(texts('.conversation-truncated')).toHaveLength(1);
  });

  it('opens one turn\'s thinking, and closes it when another conversation is shown', () => {
    const { fixture, show, texts } = render([ { query: 'Q1', response: 'A1', thinking: 'Weighing', thinkingTime: '0:03' } ]);

    fixture.nativeElement.querySelector('.thinking-header').click();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(texts('.thinking-tail')).toEqual([ 'Weighing' ]);

    show([ { query: 'Q2', response: 'A2', thinking: 'Other', thinkingTime: '0:01' } ]);
    expect(texts('.thinking-tail')).toEqual([]);
  });
});
