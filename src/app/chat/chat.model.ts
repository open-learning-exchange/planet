export interface ConversationForm {
  _id?: string;
  content: string;
  aiProvider?: AIProvider;
  context: string;
}

export interface Conversation {
  _id: string;
  _rev: string;
  user: string;
  conversations: Message[];
  title: string;
  createdDate: number;
  updatedDate: number;
  aiProvider?: ProviderName;
  shared?: boolean;
  context?: any;
}

export type ConversationChange = { title: string } | { shared: true };

export type SelectedConversation = Pick<Conversation, '_id' | 'title'>;

export interface Citation {
  title: string;
  startPage?: number;
  endPage?: number;
  quote?: string;
}

export interface Message {
  id: string;
  query: string;
  response: string;
  citations?: Citation[];
}

export type ChatStreamMessage =
  | { type: 'partial', response: string }
  | { type: 'final', completionText: string, citations?: Citation[], couchDBResponse?: { id: string, rev: string } };

export type ProviderName = string;

export interface AIProvider {
  name: ProviderName;
  label?: string;
}

export interface AIServiceStatus {
  name: ProviderName;
  label: string;
  configured: boolean;
}

export type ProviderDiscovery =
  { state: 'loading' } | { state: 'loaded', providers: AIServiceStatus[] } | { state: 'failed' };
