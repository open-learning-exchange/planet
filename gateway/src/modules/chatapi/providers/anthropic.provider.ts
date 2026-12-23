import Anthropic from '@anthropic-ai/sdk';

import { HttpError } from '../../../middleware/errors';
import {
  ChatMessage, Citation, MAX_WEB_SEARCHES, ProviderChatRequest, ProviderChatResult, ProviderDocument
} from '../models/chat.model';

// The smallest maximum output among the Claude models still offered (Haiku 4.5, Opus 4.5)
const MAX_TOKENS = 64000;
const LENGTH_STOP_REASONS = new Set([ 'max_tokens', 'model_context_window_exceeded' ]);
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

const oneLine = (quote: string): string => quote.replace(/[\s\uE000-\uF8FF]+/g, ' ').trim();

const collectCitations = (message: Anthropic.Message): Citation[] => {
  const citations = new Map<string, Citation>();
  for (const block of message.content) {
    for (const citation of block.type === 'text' ? block.citations || [] : []) {
      if (citation.type === 'web_search_result_location' && !citations.has(citation.url)) {
        const { url, title } = citation;
        citations.set(url, { 'title': title || url, url, 'quote': oneLine(citation.cited_text) });
      }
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
        citations.set(key, { ...page, 'quote': oneLine(citation.cited_text) });
      }
    }
  }
  return [ ...citations.values() ];
};

// Text on either side of a search is separate paragraphs; citations split one paragraph into adjacent text blocks
const replyText = (content: Anthropic.ContentBlock[]): string => content.reduce((reply, block, index) => {
  if (block.type !== 'text') {
    return reply;
  }
  return reply && content[index - 1].type !== 'text' ? `${reply}\n\n${block.text}` : reply + block.text;
}, '');

export async function anthropicChat(client: Anthropic, request: ProviderChatRequest): Promise<ProviderChatResult> {
  const stream = client.messages.stream({
    'model': request.model,
    'max_tokens': MAX_TOKENS,
    'system': request.instructions,
    'messages': withDocuments(request.messages, request.documents),
    // Not the newer versions: they answer 400 on models without programmatic tool calling
    'tools': request.webSearch ? [ { 'type': 'web_search_20250305', 'name': 'web_search', 'max_uses': MAX_WEB_SEARCHES } ] : undefined,
    'thinking': request.onThinking && THINKS_BY_DEFAULT.test(request.model) ? { 'type': 'adaptive', 'display': 'summarized' } : undefined,
    // Automatic caching: each turn reads the prefix the last turn cached
    'cache_control': request.oneShot ? undefined : { 'type': 'ephemeral' }
  }, { 'signal': request.signal });
  let hasText = false;
  let resumes = false;
  stream.on('contentBlock', (block) => {
    resumes = hasText && block.type !== 'text';
  });
  stream.on('text', (delta) => {
    request.onDelta?.(resumes ? `\n\n${delta}` : delta);
    hasText = true;
    resumes = false;
  });
  stream.on('thinking', (delta) => request.onThinking?.(delta));

  const message = await stream.finalMessage();
  if (UNUSABLE_STOP_REASONS.has(message.stop_reason || '')) {
    throw new Error(`AI response ended with ${message.stop_reason}`);
  }
  const text = replyText(message.content);
  const truncated = LENGTH_STOP_REASONS.has(message.stop_reason || '');
  if (!text.trim()) {
    throw truncated ? new HttpError(502, 'The AI ran out of room before it could answer') : new Error('Unexpected AI response');
  }
  return { text, 'citations': collectCitations(message), truncated };
}
