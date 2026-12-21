import Anthropic from '@anthropic-ai/sdk';

import { ChatMessage, Citation, ProviderChatRequest, ProviderChatResult, ProviderDocument } from '../models/chat.model';

const MAX_TOKENS = 16000;
const UNUSABLE_STOP_REASONS = new Set([ 'refusal', 'tool_use', 'pause_turn' ]);
const THINKS_BY_DEFAULT = /^claude-[a-z]+-([5-9]|[1-9]\d)/;

const documentBlock = (document: ProviderDocument): Anthropic.DocumentBlockParam => ({
  'type': 'document',
  'source': { 'type': 'file', 'file_id': document.fileId },
  'title': document.title,
  'citations': { 'enabled': true }
});

const withDocuments = (messages: ChatMessage[], documents: ProviderDocument[] = []): Anthropic.MessageParam[] => {
  if (!documents.length) {
    return messages;
  }
  const [ first, ...rest ] = messages;
  const blocks = documents.map(documentBlock);
  blocks[blocks.length - 1].cache_control = { 'type': 'ephemeral' };
  return [ { 'role': first.role, 'content': [ ...blocks, { 'type': 'text', 'text': first.content } ] }, ...rest ];
};

const pageCitations = (message: Anthropic.Message): Citation[] => {
  const citations = new Map<string, Citation>();
  for (const block of message.content) {
    for (const citation of block.type === 'text' ? block.citations || [] : []) {
      if (citation.type !== 'page_location') {
        continue;
      }
      const page = {
        'title': citation.document_title || '',
        'startPage': citation.start_page_number,
        'endPage': citation.end_page_number - 1
      };
      const key = JSON.stringify(page);
      if (!citations.has(key)) {
        citations.set(key, { ...page, 'quote': citation.cited_text.replace(/[\s\uE000-\uF8FF]+/g, ' ').trim() });
      }
    }
  }
  return [ ...citations.values() ];
};

export async function anthropicChat(client: Anthropic, request: ProviderChatRequest): Promise<ProviderChatResult> {
  const stream = client.messages.stream({
    'model': request.model,
    'max_tokens': MAX_TOKENS,
    'system': request.instructions,
    'messages': withDocuments(request.messages, request.documents),
    'thinking': request.onThinking && THINKS_BY_DEFAULT.test(request.model) ? { 'type': 'adaptive', 'display': 'summarized' } : undefined,
    'output_config': request.jsonSchema ? { 'format': { 'type': 'json_schema', 'schema': request.jsonSchema.schema } } : undefined,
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
  return { text, 'citations': pageCitations(message) };
}
