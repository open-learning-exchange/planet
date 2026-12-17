import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { Observable, of, Subject, throwError } from 'rxjs';

import { CouchService } from '@shared/database/couchdb.service';
import { ChatStreamMessage } from '../../chat/chat.model';
import { AiChatService } from './ai-chat.service';

describe('AiChatService', () => {
  const openai = { name: 'openai', label: 'OpenAI', configured: true };
  const gemini = { name: 'gemini', label: 'Gemini', configured: false };

  const createService = (...answers: Observable<unknown>[]) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { get: () => answers.shift() } },
        { provide: CouchService, useValue: {} }
      ]
    });
    return TestBed.inject(AiChatService);
  };

  const latest = <T>(source: Observable<T>): T => {
    let value: T;
    source.subscribe(next => value = next).unsubscribe();
    return value;
  };

  it('offers only the providers the gateway reports as configured', () => {
    const service = createService(of({ providers: [ openai, gemini ] }));

    expect(latest(service.listAIProviders())).toEqual([ openai ]);
  });

  it('reports an error as failed until a refresh succeeds', () => {
    const service = createService(throwError(() => new Error('Bad Gateway')), of({ providers: [ openai, gemini ] }));
    expect(latest(service.providerDiscovery$)).toEqual({ state: 'failed' });

    service.refreshAIProviders();
    expect(latest(service.providerDiscovery$)).toEqual({ state: 'loaded', providers: [ openai, gemini ] });
  });

  it('checks again when the providers are listed after a failed check', () => {
    const service = createService(throwError(() => new Error('Bad Gateway')), of({ providers: [ openai, gemini ] }));

    expect(latest(service.listAIProviders())).toEqual([ openai ]);
  });

  it('ignores the late failure of a request a refresh replaced', () => {
    const older = new Subject<unknown>();
    const service = createService(older, of({ providers: [ openai ] }));

    service.refreshAIProviders();
    older.error(new Error('Bad Gateway'));

    expect(latest(service.providerDiscovery$)).toEqual({ state: 'loaded', providers: [ openai ] });
  });

  describe('streamPrompt', () => {
    class FakeSocket {
      static last: FakeSocket;
      sent: string[] = [];
      closed = false;
      onopen: () => void;
      onmessage: (event: { data: string }) => void;
      onclose: () => void;
      constructor() {
        FakeSocket.last = this;
      }
      send(data: string) {
        this.sent.push(data);
      }
      close() {
        this.closed = true;
      }
      frame(message: object) {
        this.onmessage({ data: JSON.stringify(message) });
      }
    }

    const streamTurn = () => {
      vi.stubGlobal('WebSocket', FakeSocket);
      TestBed.configureTestingModule({
        providers: [ { provide: HttpClient, useValue: { get: () => of({ providers: [] }) } } ]
      });
      const turn = { messages: [] as ChatStreamMessage[], error: undefined as Error | undefined, done: false };
      const subscription = TestBed.inject(AiChatService).streamPrompt({ content: 'Hi' }).subscribe({
        next: (message) => {
          turn.messages.push(message);
        },
        error: (error) => {
          turn.error = error;
        },
        complete: () => {
          turn.done = true;
        }
      });
      return { socket: FakeSocket.last, turn, subscription };
    };

    afterEach(() => vi.unstubAllGlobals());

    it('sends the turn once the socket opens and closes the socket after the final frame', () => {
      const { socket, turn } = streamTurn();
      expect(socket.sent).toEqual([]);

      socket.onopen();
      socket.frame({ type: 'partial', response: 'Hel' });
      socket.frame({ type: 'final', completionText: 'Hello', couchDBResponse: { id: 'c1', rev: '1-a' } });

      expect(socket.sent).toEqual([ JSON.stringify({ content: 'Hi' }) ]);
      expect(turn.messages.map(({ type }) => type)).toEqual([ 'partial', 'final' ]);
      expect(turn.done).toBe(true);
      expect(socket.closed).toBe(true);
    });

    it('fails the turn with the gateway error message and closes the socket', () => {
      const { socket, turn } = streamTurn();

      socket.onopen();
      socket.frame({ type: 'error', error: 'This conversation has reached its 40-turn limit; start a new one to continue' });

      expect(turn.error.message).toBe('This conversation has reached its 40-turn limit; start a new one to continue');
      expect(socket.closed).toBe(true);
    });

    it('fails the turn when the socket closes before the final frame', () => {
      const { socket, turn } = streamTurn();

      socket.onclose();

      expect(turn.error.message).toBe('The AI service cannot be reached');
    });

    it('closes the socket when the turn is cancelled', () => {
      const { socket, subscription } = streamTurn();

      subscription.unsubscribe();

      expect(socket.closed).toBe(true);
    });
  });
});
