import Anthropic from '@anthropic-ai/sdk';

import { ProviderChatRequest, ProviderChatResult } from '../models/chat.model';

const MAX_TOKENS = 16000;
const UNUSABLE_STOP_REASONS = new Set([ 'refusal', 'tool_use', 'pause_turn' ]);
const THINKS_BY_DEFAULT = /^claude-[a-z]+-([5-9]|[1-9]\d)/;

export async function anthropicChat(client: Anthropic, request: ProviderChatRequest): Promise<ProviderChatResult> {
  const stream = client.messages.stream({
    'model': request.model,
    'max_tokens': MAX_TOKENS,
    'system': request.instructions,
    'messages': request.messages,
    'thinking': request.onThinking && THINKS_BY_DEFAULT.test(request.model) ? { 'type': 'adaptive', 'display': 'summarized' } : undefined,
    // Automatic caching: each turn reads the prefix the last turn cached
    'cache_control': request.oneShot ? undefined : { 'type': 'ephemeral' }
  }, { 'signal': request.signal });
  stream.on('text', (delta) => request.onDelta?.(delta));
  stream.on('thinking', (delta) => request.onThinking?.(delta));

  const message = await stream.finalMessage();
  if (UNUSABLE_STOP_REASONS.has(message.stop_reason || '')) {
    throw new Error(`AI response ended with ${message.stop_reason}`);
  }
  const text = message.content.map((block) => block.type === 'text' ? block.text : '').join('');
  if (!text.trim()) {
    throw new Error('Unexpected AI response');
  }
  return { text, 'citations': [] };
}
