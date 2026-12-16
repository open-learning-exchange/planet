import { describe, expect, it, vi } from 'vitest';

import { ProviderChatRequest } from '../models/chat.model';
import { anthropicChat } from './anthropic.provider';

const baseRequest = (): ProviderChatRequest => ({
  'model': 'model-test',
  'messages': [ { 'role': 'user', 'content': 'hello' } ],
  'instructions': 'BE HELPFUL'
});

const clientEnding = (content: any[], stopReason: string, deltas: string[] = []): any => {
  const stream = vi.fn(() => ({
    'on': (event: string, listener: (delta: string) => void) => event === 'text' && deltas.forEach(listener),
    'finalMessage': async () => ({ content, 'stop_reason': stopReason })
  }));
  return { 'messages': { stream } };
};

const text = (value: string) => ({ 'type': 'text', 'text': value });

describe('Anthropic provider', () => {
  it('sends the instructions as the system prompt and caches the conversation', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn');

    expect(await anthropicChat(client, baseRequest())).toEqual({ 'text': 'answer', 'citations': [] });
    expect(client.messages.stream.mock.calls[0][0]).toMatchObject({
      'model': 'model-test',
      'system': 'BE HELPFUL',
      'messages': [ { 'role': 'user', 'content': 'hello' } ],
      'cache_control': { 'type': 'ephemeral' }
    });
  });

  it('puts the documents before the first message, citations on and cached after the last, later messages unchanged', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn');
    const messages = [
      { 'role': 'user' as const, 'content': 'what is on page 2?' },
      { 'role': 'assistant' as const, 'content': 'a table' },
      { 'role': 'user' as const, 'content': 'and page 3?' }
    ];

    const documents = [ { 'fileId': 'file-1', 'title': 'guide.pdf' }, { 'fileId': 'file-2', 'title': 'notes.pdf' } ];

    await anthropicChat(client, { ...baseRequest(), messages, documents });

    expect(client.messages.stream.mock.calls[0][0].messages).toEqual([
      { 'role': 'user', 'content': [
        { 'type': 'document', 'source': { 'type': 'file', 'file_id': 'file-1' }, 'title': 'guide.pdf', 'citations': { 'enabled': true } },
        {
          'type': 'document', 'source': { 'type': 'file', 'file_id': 'file-2' }, 'title': 'notes.pdf', 'citations': { 'enabled': true },
          'cache_control': { 'type': 'ephemeral' }
        },
        { 'type': 'text', 'text': 'what is on page 2?' }
      ] },
      ...messages.slice(1)
    ]);
  });

  it('returns one citation per page range, end page inclusive, quote on one line without symbol-font glyphs', async () => {
    const page = (start: number, end: number, quote: string) => ({
      'type': 'page_location', 'document_title': 'guide.pdf', 'start_page_number': start, 'end_page_number': end, 'cited_text': quote
    });
    const client = clientEnding([
      { ...text('Water boils at 100 C'), 'citations': [ page(2, 3, 'boils at\r\n100\r\n') ] },
      text(' and '),
      { ...text('freezes at 0 C.'), 'citations': [ page(2, 3, 'boils again'), page(4, 6, '\uF0B7 freezes at 0') ] }
    ], 'end_turn');

    const result = await anthropicChat(client, baseRequest());

    expect(result.text).toBe('Water boils at 100 C and freezes at 0 C.');
    expect(result.citations).toEqual([
      { 'title': 'guide.pdf', 'startPage': 2, 'endPage': 2, 'quote': 'boils at 100' },
      { 'title': 'guide.pdf', 'startPage': 4, 'endPage': 5, 'quote': 'freezes at 0' }
    ]);
  });

  it('streams each piece of text and answers with the text blocks only', async () => {
    const client = clientEnding([ { 'type': 'thinking', 'thinking': '' }, text('an'), text('swer') ], 'end_turn', [ 'an', 'swer' ]);
    const deltas: string[] = [];

    const result = await anthropicChat(client, { ...baseRequest(), 'onDelta': (delta) => deltas.push(delta) });

    expect(result.text).toBe('answer');
    expect(deltas).toEqual([ 'an', 'swer' ]);
  });

  it.each([ 'max_tokens', 'model_context_window_exceeded' ])('keeps a reply cut off by %s', async (stopReason) => {
    const client = clientEnding([ text('partial') ], stopReason);
    await expect(anthropicChat(client, baseRequest())).resolves.toMatchObject({ 'text': 'partial' });
  });

  it.each([ 'refusal', 'tool_use', 'pause_turn' ])('refuses a reply that ended with %s', async (stopReason) => {
    const client = clientEnding([ text('answer') ], stopReason);
    await expect(anthropicChat(client, baseRequest())).rejects.toThrow(`AI response ended with ${stopReason}`);
  });

  it('refuses a reply with no text', async () => {
    const client = clientEnding([ { 'type': 'thinking', 'thinking': '' }, text('  ') ], 'max_tokens');
    await expect(anthropicChat(client, baseRequest())).rejects.toThrow('Unexpected AI response');
  });
});
