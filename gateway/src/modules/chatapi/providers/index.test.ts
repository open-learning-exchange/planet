import { describe, expect, it, vi } from 'vitest';

import { runProviderChat } from '.';
import { ProviderClient } from './clients';
import { ProviderName } from './registry';

const request = {
  'model': 'model-test',
  'messages': [ { 'role': 'user' as const, 'content': 'hello' } ],
  'jsonSchema': { 'name': 'result', 'schema': { 'type': 'object' } }
};

const provider = (name: ProviderName, create: any) => ({
  name,
  'client': { 'responses': { create }, 'chat': { 'completions': { create } } },
  'model': 'model-test'
}) as unknown as ProviderClient;

describe('runProviderChat', () => {
  it('refuses structured output with 400 for a provider without it, before calling the provider', async () => {
    for (const name of [ 'deepseek', 'anthropic' ] as ProviderName[]) {
      const create = vi.fn();
      await expect(runProviderChat(provider(name, create), request)).rejects.toMatchObject({ 'statusCode': 400 });
      expect(create).not.toHaveBeenCalled();
    }
  });

  it('sends the schema to a provider with structured output', async () => {
    const create = vi.fn().mockResolvedValue({ 'status': 'completed', 'output_text': '{}', 'output': [] });
    await runProviderChat(provider('openai', create), request);
    expect(create.mock.calls[0][0].text.format).toMatchObject({ 'type': 'json_schema', 'name': 'result' });
  });

  it('sends Gemini turns to Google\'s Interactions API', async () => {
    const events = [
      { 'event_type': 'step.delta', 'delta': { 'type': 'text', 'text': 'answer' } },
      { 'event_type': 'interaction.completed', 'interaction': { 'status': 'completed' } }
    ];
    const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body));
    const gemini: ProviderClient = { 'name': 'gemini', 'client': { 'apiKey': 'gemini-key' }, 'model': 'model-test' };

    expect(await runProviderChat(gemini, { ...request, 'jsonSchema': undefined })).toEqual({ 'text': 'answer', 'citations': [] });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/v1\/interactions$/);
    fetchMock.mockRestore();
  });
});
