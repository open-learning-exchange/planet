export interface ConversationForm {
  _id?: string;
  shareId?: string;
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
  shares?: ChatShare[];
  context?: any;
}

export interface ConversationChange {
  title: string;
}

export type ShareAudience = { type: 'community' } | { type: 'team', teamId: string };

export interface ChatShare {
  id: string;
  audience: ShareAudience;
  turns?: number;
  sharedDate: number;
}

export interface SharedChat {
  title: string;
  turns: Pick<Message, 'query' | 'response' | 'truncated'>[];
  totalTurns: number;
  live: boolean;
  sharedDate: number;
}

export interface SharedChatCopy {
  shareId: string;
  turns: SharedChat['turns'];
}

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
  truncated?: boolean;
}

export interface ChatTurn extends Omit<Message, 'id'> {
  error?: boolean;
  thinking?: string;
  thinkingStep?: string;
  thinkingTime?: string;
  thinkingLive?: boolean;
  thinkingOpen?: boolean;
}

export type ChatStreamMessage =
  | { type: 'partial', response: string }
  | { type: 'thinking', text: string }
  | { type: 'final', completionText: string, citations?: Citation[], truncated?: boolean, couchDBResponse?: { id: string, rev: string } };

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
