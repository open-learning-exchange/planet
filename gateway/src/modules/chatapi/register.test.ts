import { EventEmitter } from 'events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ 'chat': vi.fn(), 'chatNoSave': vi.fn() }));

vi.mock('../../config/couch.config', () => ({ 'couchBaseUrl': 'http://couchdb:5984' }));
vi.mock('./services/chat.service', () => mocks);
vi.mock('./services/history.service', () => ({}));
vi.mock('./providers/clients', () => ({}));

import { StreamFrame } from './models/chat.model';
import { registerChatApiWebSocket } from './register';

const amara = { 'name': 'amara', 'roles': [ 'manager' ] };

function openSocket() {
  const ws = Object.assign(new EventEmitter(), { 'send': vi.fn(), 'ping': vi.fn(), 'close': vi.fn() });
  const wss = new EventEmitter();
  registerChatApiWebSocket(wss as any);
  wss.emit('connection', ws, {}, amara);
  return ws;
}

const sent = (ws: { send: ReturnType<typeof vi.fn> }) => ws.send.mock.calls.map(([ frame ]) => JSON.parse(frame));

describe('chat socket', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('streams a turn sent with save: false without saving it, pinging the socket while the model thinks', async () => {
    mocks.chatNoSave.mockImplementation(async (
      content: string, aiProvider: unknown, context: unknown, send: (frame: StreamFrame) => void
    ) => {
      await new Promise((resolve) => setTimeout(resolve, 70000));
      send({ 'type': 'thinking', 'text': 'Reading' });
      send({ 'type': 'partial', 'response': 'Analy' });
      return { 'text': 'Analysis', 'truncated': true };
    });
    const ws = openSocket();

    ws.emit('message', Buffer.from(JSON.stringify({ 'content': 'Analyse this survey', 'save': false })));
    await vi.advanceTimersByTimeAsync(70000);

    expect(mocks.chat).not.toHaveBeenCalled();
    expect(mocks.chatNoSave).toHaveBeenCalledWith('Analyse this survey', undefined, undefined, expect.any(Function));
    expect(sent(ws)).toEqual([
      { 'type': 'thinking', 'text': 'Reading' },
      { 'type': 'partial', 'response': 'Analy' },
      { 'type': 'final', 'completionText': 'Analysis', 'truncated': true }
    ]);
    expect(ws.ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60000);
    expect(ws.ping).toHaveBeenCalledTimes(2);
  });

  it('saves a turn sent without the flag, as before, and sends its citations and cut-off flag with the final frame', async () => {
    const citations = [ { 'title': 'guide.pdf', 'startPage': 2, 'endPage': 2, 'quote': 'Hello' } ];
    mocks.chat.mockResolvedValue({
      'completionText': 'Hello', citations, 'truncated': false, 'couchSaveResponse': { 'id': 'chat-1', 'rev': '1-a' }
    });
    const ws = openSocket();

    ws.emit('message', Buffer.from(JSON.stringify({ 'content': 'Hi' })));
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.chatNoSave).not.toHaveBeenCalled();
    expect(mocks.chat).toHaveBeenCalledWith({ 'content': 'Hi' }, amara, true, expect.any(Function));
    expect(sent(ws)).toEqual([
      { 'type': 'final', 'completionText': 'Hello', citations, 'truncated': false, 'couchDBResponse': { 'id': 'chat-1', 'rev': '1-a' } }
    ]);
  });
});
