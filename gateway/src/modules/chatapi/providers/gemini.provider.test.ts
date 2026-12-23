import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ 'fetch': vi.fn(), 'sleep': vi.fn() }));

vi.mock('timers/promises', () => ({ 'setTimeout': mocks.sleep }));

import { ProviderChatRequest } from '../models/chat.model';
import { geminiChat, geminiModel } from './gemini.provider';

const client = { 'apiKey': 'gemini-key' };
const baseRequest = (): ProviderChatRequest => ({
  'model': 'model-test',
  'messages': [ { 'role': 'user', 'content': 'hello' } ],
  'instructions': 'BE HELPFUL'
});

const data = (event: unknown) => `event: message\ndata: ${JSON.stringify(event)}\n\n`;
const delta = (value: Record<string, unknown>) => data({ 'event_type': 'step.delta', 'index': 0, 'delta': value });
const text = (value: string) => delta({ 'type': 'text', 'text': value });
const thought = (value: string) => delta({ 'type': 'thought_summary', 'content': { 'type': 'text', 'text': value } });
const ended = (status: string) => `${data({ 'event_type': 'interaction.completed', 'interaction': { status } })}data: [DONE]\n\n`;
const refusal = (status: number, message: string) => new Response(JSON.stringify({ 'error': { message } }), { status });

const answer = (...parts: string[]) => mocks.fetch.mockResolvedValueOnce(new Response(parts.join('')));
const sentBody = () => JSON.parse(mocks.fetch.mock.calls[0][1].body);

describe('Gemini provider', () => {
  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.sleep.mockReset().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', mocks.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends the prompt and the whole conversation, and asks Google not to store it', async () => {
    const { signal } = new AbortController();
    const messages = [
      { 'role': 'user' as const, 'content': 'What is a half?' },
      { 'role': 'assistant' as const, 'content': 'One of two equal parts.' },
      { 'role': 'user' as const, 'content': 'And a third?' }
    ];
    answer(text('answer'), ended('completed'));

    expect(await geminiChat(client, { ...baseRequest(), messages, signal })).toEqual({ 'text': 'answer', 'citations': [] });
    expect(sentBody()).toEqual({
      'model': 'model-test',
      'system_instruction': 'BE HELPFUL',
      'store': false,
      'stream': true,
      'input': [
        { 'type': 'user_input', 'content': [ { 'type': 'text', 'text': 'What is a half?' } ] },
        { 'type': 'model_output', 'content': [ { 'type': 'text', 'text': 'One of two equal parts.' } ] },
        { 'type': 'user_input', 'content': [ { 'type': 'text', 'text': 'And a third?' } ] }
      ]
    });
    expect(mocks.fetch.mock.calls[0][1]).toMatchObject({ signal, 'headers': { 'x-goog-api-key': 'gemini-key' } });
  });

  it('streams thought summaries and Google\'s keep-alives as thinking, apart from the reply', async () => {
    const onDelta = vi.fn();
    const onThinking = vi.fn();
    answer(
      thought('Counting halves'), ': keep-alive\n\n', delta({ 'type': 'thought_signature', 'signature': 'abc' }),
      text('One '), text('half'), ended('completed')
    );

    expect((await geminiChat(client, { ...baseRequest(), onDelta, onThinking })).text).toEqual('One half');
    expect(onDelta.mock.calls).toEqual([ [ 'One ' ], [ 'half' ] ]);
    expect(onThinking.mock.calls).toEqual([ [ '' ], [ 'Counting halves' ], [ '' ] ]);
    expect(sentBody().generation_config).toEqual({ 'thinking_summaries': 'auto' });
  });

  it('reads events and characters split anywhere between network chunks', async () => {
    const bytes = new TextEncoder().encode(text('نصف ½ 😀') + ended('completed'));
    mocks.fetch.mockResolvedValue(new Response(new ReadableStream({
      'start': (controller) => {
        bytes.forEach((byte) => controller.enqueue(new Uint8Array([ byte ])));
        controller.close();
      }
    })));

    expect((await geminiChat(client, baseRequest())).text).toEqual('نصف ½ 😀');
  });

  it('keeps a finished reply when the connection drops before closing', async () => {
    const parts = [ text('answer') + ended('completed') ];
    mocks.fetch.mockResolvedValue(new Response(new ReadableStream({
      'pull': (controller) => {
        const part = parts.shift();
        if (part) {
          controller.enqueue(new TextEncoder().encode(part));
        } else {
          controller.error(new Error('socket hang up'));
        }
      }
    }, { 'highWaterMark': 0 })));

    expect((await geminiChat(client, baseRequest())).text).toEqual('answer');
  });

  it('reads events without a space after the field name', async () => {
    answer((text('One ') + text('half') + ended('completed')).replace(/data: /g, 'data:'));

    expect((await geminiChat(client, baseRequest())).text).toEqual('One half');
  });

  it('keeps a reply cut off by the length limit', async () => {
    for (const status of [ 'incomplete', 'requires_continuation' ]) {
      answer(text('Half an ans'), ended(status));
      expect((await geminiChat(client, baseRequest())).text).toEqual('Half an ans');
    }
  });

  it('refuses a reply that failed, stopped without finishing, or has no text', async () => {
    answer(text('Half'), data({ 'event_type': 'error', 'error': { 'code': 'gateway_timeout', 'message': 'Deadline expired' } }));
    await expect(geminiChat(client, baseRequest())).rejects.toThrow('Deadline expired');
    answer(text('Half'), ended('failed'));
    await expect(geminiChat(client, baseRequest())).rejects.toThrow('ended with failed');
    answer(text('Half'));
    await expect(geminiChat(client, baseRequest())).rejects.toThrow('ended with undefined');
    answer(ended('completed'));
    await expect(geminiChat(client, baseRequest())).rejects.toThrow('Unexpected AI response');
  });

  it('reports Google giving up mid-reply for high demand as unavailable, without trying again', async () => {
    answer(text('Half'), data({ 'event_type': 'error', 'error': { 'code': 'service_unavailable', 'message': 'high demand' } }));

    await expect(geminiChat(client, baseRequest())).rejects.toMatchObject({ 'status': 503, 'message': 'high demand' });
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('tries again when Google is overloaded, and gives up with its error after two more tries', async () => {
    mocks.fetch.mockResolvedValueOnce(refusal(503, 'high demand'));
    answer(text('answer'), ended('completed'));
    expect((await geminiChat(client, baseRequest())).text).toEqual('answer');
    expect(mocks.fetch).toHaveBeenCalledTimes(2);

    mocks.fetch.mockReset().mockImplementation(async () => refusal(503, 'high demand'));
    await expect(geminiChat(client, baseRequest())).rejects.toMatchObject({ 'status': 503, 'message': '503 high demand' });
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it('tries again after a rate limit or a dropped connection', async () => {
    mocks.fetch.mockResolvedValueOnce(refusal(429, 'slow down')).mockRejectedValueOnce(new TypeError('fetch failed'));
    answer(text('answer'), ended('completed'));

    expect((await geminiChat(client, baseRequest())).text).toEqual('answer');
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });

  it('stops trying once the turn is aborted', async () => {
    mocks.fetch.mockRejectedValue(new Error('aborted'));

    await expect(geminiChat(client, { ...baseRequest(), 'signal': AbortSignal.abort() })).rejects.toThrow('aborted');
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('reports a refusal at once, with the status the failure messages need', async () => {
    mocks.fetch.mockResolvedValue(refusal(404, 'Model not found'));
    await expect(geminiChat(client, baseRequest())).rejects.toMatchObject({ 'status': 404 });
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });

  it('checks a model only once', async () => {
    mocks.fetch.mockResolvedValue(refusal(503, 'high demand'));
    await expect(geminiModel(client, 'model-test', new AbortController().signal)).rejects.toMatchObject({ 'status': 503 });
    expect(mocks.fetch).toHaveBeenCalledOnce();
  });
});
