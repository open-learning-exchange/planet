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

  it('answers without a search tool from a provider that has none, with web search on', async () => {
    const create = vi.fn().mockResolvedValue({ 'choices': [ { 'message': { 'content': 'answer' }, 'finish_reason': 'stop' } ] });
    const result = await runProviderChat(provider('deepseek', create), { ...request, 'jsonSchema': undefined, 'webSearch': true });
    expect(result.text).toBe('answer');
    expect(create.mock.calls[0][0]).not.toHaveProperty('tools');
  });
});
