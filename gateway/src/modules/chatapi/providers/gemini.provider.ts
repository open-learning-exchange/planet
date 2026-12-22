import { setTimeout as sleep } from 'timers/promises';

import { ChatMessage, ProviderChatRequest, ProviderChatResult } from '../models/chat.model';

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1';
const MAX_RETRIES = 2;
const USABLE_STATUSES = new Set([ 'completed', 'incomplete', 'requires_continuation' ]);

export interface GeminiClient {
  apiKey: string;
}

interface GeminiEvent {
  event_type: string;
  delta?: { type: string; text?: string; content?: { text?: string } };
  interaction?: { status: string };
  error?: { code?: string; message?: string };
}

async function requestOnce({ apiKey }: GeminiClient, path: string, init: RequestInit): Promise<Response> {
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': apiKey };
  const response = await fetch(`${GEMINI_URL}${path}`, { ...init, headers });
  if (!response.ok) {
    const body: any = await response.json().catch(() => undefined);
    throw Object.assign(new Error(`${response.status} ${body?.error?.message}`), { 'status': response.status });
  }
  return response;
}

async function geminiFetch(client: GeminiClient, path: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestOnce(client, path, init);
    } catch (error: any) {
      const refused = error.status < 500 && error.status !== 429;
      if (refused || attempt === MAX_RETRIES || init.signal?.aborted) {
        throw error;
      }
    }
    await sleep(1000 * 2 ** attempt, undefined, { 'signal': init.signal ?? undefined });
  }
}

export const geminiModel = (client: GeminiClient, model: string, signal: AbortSignal): Promise<Response> =>
  requestOnce(client, `/models/${encodeURIComponent(model)}`, { signal });

async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let unfinished = '';
  for await (const chunk of body) {
    const lines = (unfinished + decoder.decode(chunk, { 'stream': true })).split('\n');
    unfinished = lines.pop() as string;
    yield* lines;
  }
}

const toInput = (messages: ChatMessage[]) => messages.map(({ role, content }) => ({
  'type': role === 'user' ? 'user_input' : 'model_output', 'content': [ { 'type': 'text', 'text': content } ]
}));

export async function geminiChat(client: GeminiClient, request: ProviderChatRequest): Promise<ProviderChatResult> {
  request.onThinking?.('');
  const response = await geminiFetch(client, '/interactions', {
    'method': 'POST',
    'signal': request.signal,
    'body': JSON.stringify({
      'model': request.model,
      'input': toInput(request.messages),
      'system_instruction': request.instructions,
      'store': false,
      'stream': true,
      'generation_config': request.onThinking ? { 'thinking_summaries': 'auto' } : undefined
    })
  });

  let text = '';
  let status: string | undefined;
  for await (const line of readLines(response.body as ReadableStream<Uint8Array>)) {
    if (line.startsWith(': keep-alive')) {
      request.onThinking?.('');
    }
    if (!line.startsWith('data:')) {
      continue;
    }
    const event: GeminiEvent = JSON.parse(line.slice('data:'.length));
    if (event.event_type === 'error') {
      throw Object.assign(new Error(event.error?.message || 'AI response failed'), {
        'status': event.error?.code === 'service_unavailable' ? 503 : undefined
      });
    }
    if (event.event_type === 'interaction.completed') {
      status = event.interaction?.status;
      break;
    }
    const { delta } = event;
    if (delta?.type === 'text' && delta.text) {
      text += delta.text;
      request.onDelta?.(delta.text);
    } else if (delta?.type === 'thought_summary' && delta.content?.text) {
      request.onThinking?.(delta.content.text);
    }
  }
  if (!USABLE_STATUSES.has(status || '')) {
    throw new Error(`AI response ended with ${status}`);
  }
  if (!text.trim()) {
    throw new Error('Unexpected AI response');
  }
  return { text, 'citations': [] };
}
