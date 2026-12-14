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
