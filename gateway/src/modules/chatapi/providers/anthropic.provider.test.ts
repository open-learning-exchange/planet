import { describe, expect, it, vi } from 'vitest';

import { ProviderChatRequest } from '../models/chat.model';
import { anthropicChat } from './anthropic.provider';

const baseRequest = (): ProviderChatRequest => ({
  'model': 'model-test',
  'messages': [ { 'role': 'user', 'content': 'hello' } ],
  'instructions': 'BE HELPFUL'
});

const clientEnding = (content: any[], stopReason: string, deltas: string[] = [], thinking: string[] = []): any => {
  const stream = vi.fn(() => ({
    'on': (event: string, listener: (delta: string) => void) => ({ 'text': deltas, thinking }[event] || []).forEach(listener),
    'finalMessage': async () => ({ content, 'stop_reason': stopReason })
  }));
  return { 'messages': { stream } };
};

const text = (value: string) => ({ 'type': 'text', 'text': value });

describe('Anthropic provider', () => {
  it('sends the instructions as the system prompt and caches the conversation', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn');

    expect(await anthropicChat(client, baseRequest())).toEqual({ 'text': 'answer', 'citations': [], 'truncated': false });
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

  it('searches the web only when asked, at most three times, and links each page once', async () => {
    const page = (url: string, title: string | null) => ({ 'type': 'web_search_result_location', url, title, 'cited_text': 'quote\n\n' });
    const client = clientEnding([
      { 'type': 'web_search_tool_result', 'content': { 'type': 'web_search_tool_result_error', 'error_code': 'unavailable' } },
      { ...text('news'), 'citations': [ page('https://a.org', 'A'), page('https://a.org', 'A'), page('https://b.org', null) ] }
    ], 'end_turn');

    const result = await anthropicChat(client, { ...baseRequest(), 'webSearch': true });
    await anthropicChat(client, baseRequest());

    const [ [ searching ], [ plain ] ] = client.messages.stream.mock.calls;
    expect(searching.tools).toEqual([ { 'type': 'web_search_20250305', 'name': 'web_search', 'max_uses': 3 } ]);
    expect(plain.tools).toBeUndefined();
    expect(result).toEqual({ 'text': 'news', 'citations': [
      { 'title': 'A', 'url': 'https://a.org', 'quote': 'quote' }, { 'title': 'https://b.org', 'url': 'https://b.org', 'quote': 'quote' }
    ], 'truncated': false });
  });

  it('starts a new paragraph after a search, streamed and saved alike, but not between cited pieces', async () => {
    const content = [
      text('I will search.'), { 'type': 'server_tool_use' }, { 'type': 'web_search_tool_result' }, text('It rained'), text(' today.')
    ];
    const listeners: Record<string, (value: any) => void> = {};
    const stream = () => ({
      'on': (event: string, listener: (value: any) => void) => {
        listeners[event] = listener;
      },
      'finalMessage': async () => {
        content.forEach((block) => {
          if ('text' in block) {
            listeners.text(block.text);
          }
          listeners.contentBlock(block);
        });
        return { content, 'stop_reason': 'end_turn' };
      }
    });
    const deltas: string[] = [];

    const result = await anthropicChat({ 'messages': { stream } } as any, { ...baseRequest(), 'onDelta': (delta) => deltas.push(delta) });

    expect(result.text).toBe('I will search.\n\nIt rained today.');
    expect(deltas.join('')).toBe(result.text);
  });

  it('keeps the indentation a reply opens with, after thinking', async () => {
    const client = clientEnding([ { 'type': 'thinking', 'thinking': '' }, text('    code') ], 'end_turn');

    expect((await anthropicChat(client, baseRequest())).text).toBe('    code');
  });

  it('does not pay to cache a one-shot turn', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn');

    await anthropicChat(client, { ...baseRequest(), 'oneShot': true });

    expect(client.messages.stream.mock.calls[0][0].cache_control).toBeUndefined();
  });

  it('streams each piece of text and answers with the text blocks only', async () => {
    const client = clientEnding([ { 'type': 'thinking', 'thinking': '' }, text('an'), text('swer') ], 'end_turn', [ 'an', 'swer' ]);
    const deltas: string[] = [];

    const result = await anthropicChat(client, { ...baseRequest(), 'onDelta': (delta) => deltas.push(delta) });

    expect(result.text).toBe('answer');
    expect(deltas).toEqual([ 'an', 'swer' ]);
  });

  it('shows the thinking Claude 5 hides by default, without turning thinking on for older models', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn', [ 'answer' ], [ 'Weighing the options' ]);
    const thinking: string[] = [];
    const streamed = { ...baseRequest(), 'onDelta': () => undefined, 'onThinking': (delta: string) => thinking.push(delta) };

    await anthropicChat(client, { ...streamed, 'model': 'claude-sonnet-5-5' });
    await anthropicChat(client, { ...streamed, 'model': 'claude-haiku-4-5' });

    expect(client.messages.stream.mock.calls[0][0].thinking).toEqual({ 'type': 'adaptive', 'display': 'summarized' });
    expect(client.messages.stream.mock.calls[1][0].thinking).toBeUndefined();
    expect(thinking).toEqual([ 'Weighing the options', 'Weighing the options' ]);
  });

  it.each([ 'max_tokens', 'model_context_window_exceeded' ])('keeps a reply cut off by %s and flags it', async (stopReason) => {
    const client = clientEnding([ text('partial') ], stopReason);
    await expect(anthropicChat(client, baseRequest())).resolves.toMatchObject({ 'text': 'partial', 'truncated': true });
  });

  it('asks for room for Claude 5 to think and still answer', async () => {
    const client = clientEnding([ text('answer') ], 'end_turn');
    await anthropicChat(client, baseRequest());
    expect(client.messages.stream.mock.calls[0][0].max_tokens).toBe(64000);
  });

  it.each([ 'refusal', 'tool_use', 'pause_turn' ])('refuses a reply that ended with %s', async (stopReason) => {
    const client = clientEnding([ text('answer') ], stopReason);
    await expect(anthropicChat(client, baseRequest())).rejects.toThrow(`AI response ended with ${stopReason}`);
  });

  it('refuses a reply with no text', async () => {
    const client = clientEnding([ text('  ') ], 'end_turn');
    await expect(anthropicChat(client, baseRequest())).rejects.toThrow('Unexpected AI response');
  });

  it('says the AI ran out of room when it spent the whole cap thinking', async () => {
    const client = clientEnding([ { 'type': 'thinking', 'thinking': 'Weighing' } ], 'max_tokens');
    await expect(anthropicChat(client, baseRequest())).rejects.toMatchObject({
      'statusCode': 502, 'message': 'The AI ran out of room before it could answer'
    });
  });
});
