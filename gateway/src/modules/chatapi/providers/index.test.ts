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
  'client': { 'responses': { create }, 'chat': { 'completions': { create } }, 'messages': { 'stream': create } },
  'model': 'model-test'
}) as unknown as ProviderClient;

describe('runProviderChat', () => {
  it('refuses structured output with 400 for a provider without it, before calling the provider', async () => {
    for (const name of [ 'deepseek', 'gemini' ] as ProviderName[]) {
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

  it('sends the schema to Claude as its output format', async () => {
    const create = vi.fn().mockReturnValue({
      'on': () => undefined,
      'finalMessage': async () => ({ 'content': [ { 'type': 'text', 'text': '{}' } ], 'stop_reason': 'end_turn' })
    });
    await runProviderChat(provider('anthropic', create), request);
    expect(create.mock.calls[0][0].output_config).toEqual({ 'format': { 'type': 'json_schema', 'schema': { 'type': 'object' } } });
  });
});
