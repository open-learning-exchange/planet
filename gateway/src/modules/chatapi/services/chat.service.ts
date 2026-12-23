import { DocumentInsertResponse } from 'nano';

import { chatDB } from '../../../config/couch.config';
import { SessionInfo } from '../../../middleware/auth';
import { HttpError } from '../../../middleware/errors';
import { getConfiguration } from '../../../services/config.service';
import { isPlainDocId } from '../utils/db.utils';
import { aiChat, truncateText } from '../utils/chat-helpers.utils';
import { AIProvider, ChatItem, ChatMessage, Citation, StreamFrame } from '../models/chat.model';
import { DbDoc, ForkSource } from '../models/db-doc.model';
import { ProviderClient, providerClient } from '../providers/clients';
import { canUseConversation, isTeamMember } from './access.service';
import { getSharedChat } from './share.service';

const MAX_TURNS = 40;
const TITLE_MAX_LENGTH = 60;

const notOwner = () => new HttpError(403, 'Only the owner, or members of its team, can continue this conversation');
const missing = (error: any): never => {
  throw error?.statusCode === 404 ? new HttpError(404, 'Conversation not found') : error;
};

async function checkTurn(content: unknown, aiProvider?: AIProvider): Promise<ProviderClient> {
  if (!content || typeof content !== 'string') {
    throw new HttpError(400, '"data.content" must be a non-empty string');
  }
  return providerClient(aiProvider);
}

const turnLimit = () => new HttpError(
  409, `This conversation has reached its ${MAX_TURNS}-turn limit; start a new one to continue`, 'conversation_turn_limit'
);

async function openConversation(id: string, session: SessionInfo): Promise<DbDoc> {
  const doc = await chatDB.get(id).catch(missing) as DbDoc;
  if (!await canUseConversation(doc, session)) {
    throw notOwner();
  }
  if (doc.conversations.length >= MAX_TURNS) {
    throw turnLimit();
  }
  return doc;
}

async function openShare(shareId: string, session: SessionInfo): Promise<{ title: string; turns: ChatItem[]; forkedFrom: ForkSource }> {
  const shared = await getSharedChat(shareId, session);
  if (!shared) {
    throw new HttpError(404, 'Shared chat not found');
  }
  if (shared.totalTurns >= MAX_TURNS) {
    throw turnLimit();
  }
  const copiedDate = Date.now();
  return {
    'title': shared.title,
    'turns': shared.turns.map((turn, index) => ({ 'id': `${copiedDate}-${index}`, ...turn })),
    'forkedFrom': { shareId, 'turns': shared.totalTurns }
  };
}

const historyMessages = (turns: ChatItem[]): ChatMessage[] => turns.flatMap(({ query, response }) => [
  { 'role': 'user' as const, 'content': query },
  { 'role': 'assistant' as const, 'content': response }
]);

async function addTurn(stored: DbDoc, session: SessionInfo, change: Partial<DbDoc>, turn: ChatItem): Promise<DocumentInsertResponse> {
  const withTurn = (doc: DbDoc) => ({
    ...doc, ...change, 'context': change.context ?? doc.context, 'conversations': [ ...doc.conversations, turn ], 'updatedDate': Date.now()
  });
  try {
    return await chatDB.insert(withTurn(stored));
  } catch (error: any) {
    if (error?.statusCode !== 409) {
      throw error;
    }
    return await chatDB.insert(withTurn(await openConversation(stored._id, session)));
  }
}

/**
 * Create a chat conversation & save in couchdb
 * @param data - Chat data including content and additional information
 * @param session - The member chatting, from the gateway's session check
 * @param stream - Boolean to set streaming on or off
 * @param sendFrame - Sends each reply and thinking frame when streaming is enabled
 * @returns Object with completion text and CouchDB save response
 */
export async function chat(data: any, session: SessionInfo, stream?: boolean, sendFrame?: (frame: StreamFrame) => void): Promise<{
  completionText: string;
  citations: Citation[];
  truncated: boolean;
  couchSaveResponse: DocumentInsertResponse;
}> {
  const { content } = data;
  const provider = await checkTurn(content, data.aiProvider);
  const { promptProfiles } = await getConfiguration();

  if (data._id && !isPlainDocId(data._id)) {
    throw notOwner();
  }
  const stored = data._id ? await openConversation(data._id, session) : undefined;
  const copied = !stored && data.shareId !== undefined ? await openShare(String(data.shareId), session) : undefined;
  if (!stored && data.teamId !== undefined && !await isTeamMember(data.teamId, session)) {
    throw new HttpError(403, 'Only members of this team can start its chats');
  }
  const teamId = stored ? stored.teamId : data.teamId;
  const context = data.context ?? stored?.context;
  const earlierTurns = stored?.conversations ?? copied?.turns ?? [];
  const messages: ChatMessage[] = [ ...historyMessages(earlierTurns), { 'role': 'user', content } ];

  const instructions = (context && promptProfiles.course_help) || promptProfiles.general_chat;

  const { 'text': completionText, citations, truncated } =
    await aiChat(messages, provider, instructions, context, stream ? sendFrame : undefined);

  const turn: ChatItem = {
    'id': Date.now().toString(), ...(teamId && { 'user': session.name }), 'query': content, 'response': completionText,
    ...(citations.length ? { citations } : {}), ...(truncated && { truncated })
  };
  const change = { 'aiProvider': provider.name, 'context': data.context };
  if (stored) {
    return { completionText, citations, truncated, 'couchSaveResponse': await addTurn(stored, session, change, turn) };
  }
  const created: Partial<DbDoc> = {
    ...change,
    'user': session.name,
    ...(teamId && { teamId }),
    'title': copied?.title ?? truncateText(content, TITLE_MAX_LENGTH),
    'conversations': [ ...earlierTurns, turn ],
    'createdDate': Date.now(),
    ...(copied && { 'forkedFrom': copied.forkedFrom })
  };
  return { completionText, citations, truncated, 'couchSaveResponse': await chatDB.insert(created) };
}

export async function chatNoSave(
  content: any,
  aiProvider?: AIProvider,
  context?: any,
  sendFrame?: (frame: StreamFrame) => void
): Promise<{ text: string; truncated: boolean }> {
  const provider = await checkTurn(content, aiProvider);
  const messages: ChatMessage[] = [];

  messages.push({ 'role': 'user', content });

  // One-off prompts such as survey analysis carry their own instructions, so they skip the Planet prompt
  const { text, truncated } = await aiChat(messages, provider, '', context, sendFrame, true);
  return { text, truncated };
}
