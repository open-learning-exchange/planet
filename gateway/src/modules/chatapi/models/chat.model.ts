import { ProviderName } from '../providers/registry';

export interface AIProvider {
  name: ProviderName;
}

export interface ProviderStatus {
  name: ProviderName;
  label: string;
  configured: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface Citation {
  title: string;
  url?: string;
  startPage?: number;
  endPage?: number;
  quote?: string;
}

export interface ChatItem {
  id: string;
  query: string;
  response: string;
  citations?: Citation[];
  truncated?: boolean;
}

export interface ProviderDocument {
  fileId: string;
  title: string;
}

export const MAX_WEB_SEARCHES = 3;

/** Request handed to a provider adapter. */
export interface ProviderChatRequest {
  model: string;
  messages: ChatMessage[];
  instructions?: string;
  documents?: ProviderDocument[];
  onDelta?: (delta: string) => void;
  onThinking?: (delta: string) => void;
  vectorStoreIds?: string[];
  jsonSchema?: {
    name: string;
    schema: Record<string, unknown>;
  };
  oneShot?: boolean;
  webSearch?: boolean;
  signal?: AbortSignal;
}

export type StreamFrame = { type: 'partial'; response: string } | { type: 'thinking'; text: string };

export interface ProviderChatResult {
  text: string;
  citations: Citation[];
  truncated: boolean;
}

