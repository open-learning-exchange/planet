import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  'get': vi.fn(),
  'insert': vi.fn(),
  'aiChat': vi.fn(),
  'providerClient': vi.fn(),
  'getSharedChat': vi.fn(),
  'findTeams': vi.fn(),
  'promptProfiles': { 'general_chat': '', 'course_help': '' }
}));

vi.mock('../../../config/couch.config', () => ({
  'chatDB': { 'get': mocks.get, 'insert': mocks.insert },
  'teamsDB': { 'find': mocks.findTeams },
  'couchBaseUrl': 'http://couchdb:5984',
  'resourceDB': {}
}));
vi.mock('../utils/chat-helpers.utils', async (importOriginal) => ({
  ...await importOriginal<typeof import('../utils/chat-helpers.utils')>(), 'aiChat': mocks.aiChat
}));
vi.mock('../../../services/config.service', () => ({
  'getConfiguration': async () => ({ 'code': 'planet-a', 'promptProfiles': mocks.promptProfiles })
}));
vi.mock('../providers/clients', () => ({ 'providerClient': mocks.providerClient }));
vi.mock('./share.service', () => ({ 'getSharedChat': mocks.getSharedChat }));

import { HttpError } from '../../../middleware/errors';
import { chat, chatNoSave } from './chat.service';

const amara = { 'name': 'amara', 'roles': [ 'learner' ] };
const share = { 'id': 'share-1', 'audience': { 'type': 'community' }, 'sharedDate': 1 };
const brianConversation = {
  '_id': 'chat-1',
  '_rev': '1-a',
  'user': 'brian',
  'title': 'Fractions',
  'createdDate': 1,
  'aiProvider': 'openai',
  'conversations': [ { 'query': 'What is a half?', 'response': 'One of two equal parts.' } ]
};

describe('chat ownership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insert.mockResolvedValue({ 'id': 'chat-1', 'rev': '2-b' });
    mocks.aiChat.mockResolvedValue({ 'text': 'An answer', 'citations': [] });
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'client': {}, 'model': 'model-test' });
  });

  it('saves a new conversation under the session member, whatever the body says', async () => {
    await chat({ 'content': 'Hello', 'user': 'brian' }, amara, false);
    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({ 'user': 'amara' }));
    expect(mocks.providerClient).toHaveBeenCalledWith(undefined);
  });

  it('refuses turns on another member\'s conversation and writes nothing', async () => {
    mocks.get.mockResolvedValue(brianConversation);
    await expect(chat({ 'content': 'And a third?', '_id': 'chat-1', 'user': 'brian' }, amara, false))
      .rejects.toMatchObject({ 'statusCode': 403 });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.aiChat).not.toHaveBeenCalled();
  });

  it('refuses a design-document id before reading anything', async () => {
    await expect(chat({ 'content': 'x', '_id': '_design/../chat-1' }, amara, false)).rejects.toMatchObject({ 'statusCode': 403 });
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('refuses a turn without content, saved or not, before anything else', async () => {
    await expect(chat({ 'aiProvider': { 'name': 'openai' } }, amara, false)).rejects.toMatchObject({ 'statusCode': 400 });
    await expect(chatNoSave(undefined, { 'name': 'openai' })).rejects.toMatchObject({ 'statusCode': 400 });
    expect(mocks.providerClient).not.toHaveBeenCalled();
  });

  it('streams a turn it does not save as one-shot, without the Planet prompt, and returns whether it was cut off', async () => {
    const send = vi.fn();
    mocks.aiChat.mockResolvedValueOnce({ 'text': 'Analysis', 'citations': [], 'truncated': true });

    const reply = await chatNoSave('Analyse this survey', { 'name': 'openai' }, undefined, send);

    expect(reply).toEqual({ 'text': 'Analysis', 'truncated': true });

    const turn = [ { 'role': 'user', 'content': 'Analyse this survey' } ];
    expect(mocks.aiChat).toHaveBeenCalledWith(turn, expect.anything(), '', undefined, send, true);
  });

  it('answers a conversation that no longer exists with 404', async () => {
    mocks.get.mockRejectedValue({ 'statusCode': 404, 'error': 'not_found', 'message': 'deleted' });
    await expect(chat({ 'content': 'Still there?', '_id': 'chat-1' }, amara, false))
      .rejects.toMatchObject({ 'statusCode': 404, 'message': 'Conversation not found' });
  });

  it('refuses a provider that cannot answer before writing anything', async () => {
    mocks.providerClient.mockRejectedValue(new HttpError(400, 'unknown provider'));
    await expect(chat({ 'content': 'Hello', 'aiProvider': { 'name': 'nope' } }, amara, false)).rejects.toMatchObject({ 'statusCode': 400 });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('lets the owner continue', async () => {
    mocks.get.mockResolvedValue({ ...brianConversation, 'user': 'amara' });
    await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);
    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({ '_id': 'chat-1', 'user': 'amara' }));
  });

  it('stores only the turn\'s fields from the body', async () => {
    await chat({ 'content': 'Hello', 'title': 'Not this', 'shared': true, 'createdDate': 0 }, amara, false);
    const saved = mocks.insert.mock.lastCall?.[0];
    expect(saved).toMatchObject({ 'title': 'Hello' });
    expect(saved).not.toHaveProperty('shared');
    expect(saved.createdDate).toBeGreaterThan(0);
  });

  it('continues from the stored revision and fields, not the body\'s', async () => {
    const sentRevisions: string[] = [];
    mocks.insert.mockImplementation(async (doc) => {
      sentRevisions.push(doc._rev);
      return { 'id': 'chat-1', 'rev': '2-b' };
    });
    mocks.get.mockResolvedValue({ ...brianConversation, 'user': 'amara', 'shares': [ share ], 'context': { 'type': 'coursestep' } });

    await chat({ 'content': 'And a third?', '_id': 'chat-1', '_rev': '0-stale' }, amara, false);

    expect(sentRevisions[0]).toEqual('1-a');
    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({
      'shares': [ share ],
      'title': 'Fractions',
      'context': { 'type': 'coursestep' }
    }));
  });
});

describe('chat saving', () => {
  const amaraConversation = { ...brianConversation, 'user': 'amara' };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.get.mockResolvedValue(amaraConversation);
    mocks.insert.mockResolvedValue({ 'id': 'chat-1', 'rev': '2-b' });
    mocks.aiChat.mockResolvedValue({ 'text': 'One of three equal parts.', 'citations': [] });
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'client': {}, 'model': 'model-test' });
  });

  it('writes nothing when the provider fails, in a new conversation or an existing one', async () => {
    mocks.aiChat.mockRejectedValue(new HttpError(502, 'The AI provider could not answer'));

    await expect(chat({ 'content': 'Hello' }, amara, false)).rejects.toMatchObject({ 'statusCode': 502 });
    await expect(chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false)).rejects.toMatchObject({ 'statusCode': 502 });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('replays the whole conversation and saves the answered turn in one write', async () => {
    await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);

    expect(mocks.aiChat.mock.lastCall?.[0]).toEqual([
      { 'role': 'user', 'content': 'What is a half?' },
      { 'role': 'assistant', 'content': 'One of two equal parts.' },
      { 'role': 'user', 'content': 'And a third?' }
    ]);
    expect(mocks.insert).toHaveBeenCalledOnce();
    expect(mocks.insert.mock.lastCall?.[0].conversations).toEqual([
      amaraConversation.conversations[0],
      expect.objectContaining({ 'query': 'And a third?', 'response': 'One of three equal parts.' })
    ]);
  });

  it('adds the turn to the newer document when another request wrote first, without asking the provider again', async () => {
    mocks.get.mockResolvedValueOnce(amaraConversation)
      .mockResolvedValueOnce({ ...amaraConversation, '_rev': '2-renamed', 'title': 'Thirds', 'context': { 'type': 'coursestep' } });
    mocks.insert.mockRejectedValueOnce({ 'statusCode': 409, 'error': 'conflict' });

    await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);

    expect(mocks.aiChat).toHaveBeenCalledOnce();
    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({
      '_rev': '2-renamed',
      'title': 'Thirds',
      'context': { 'type': 'coursestep' }
    }));
    expect(mocks.insert.mock.lastCall?.[0].conversations).toHaveLength(2);
  });

  it('refuses turn 41 with its code before asking the provider', async () => {
    mocks.get.mockResolvedValue({ ...amaraConversation, 'conversations': Array(40).fill(amaraConversation.conversations[0]) });

    await expect(chat({ 'content': 'One more?', '_id': 'chat-1' }, amara, false))
      .rejects.toMatchObject({ 'statusCode': 409, 'code': 'conversation_turn_limit' });
    expect(mocks.aiChat).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('keeps a reply\'s citations on its turn and returns them, and adds no field to a turn without any', async () => {
    const citations = [ { 'title': 'fractions.pdf', 'startPage': 4, 'endPage': 4, 'quote': 'A third is one of three equal parts.' } ];
    mocks.aiChat.mockResolvedValueOnce({ 'text': 'One of three equal parts.', citations });

    const reply = await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);
    await chat({ 'content': 'And a quarter?', '_id': 'chat-1' }, amara, false);

    const [ cited, uncited ] = mocks.insert.mock.calls.map(([ doc ]) => doc.conversations.at(-1));
    expect(reply.citations).toEqual(citations);
    expect(cited.citations).toEqual(citations);
    expect(uncited).not.toHaveProperty('citations');
  });

  it('marks a cut-off reply on its turn and returns the flag, and adds no field to a complete one', async () => {
    mocks.aiChat.mockResolvedValueOnce({ 'text': 'One of three', 'citations': [], 'truncated': true })
      .mockResolvedValueOnce({ 'text': 'One of four', 'citations': [], 'truncated': false });

    const reply = await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);
    await chat({ 'content': 'And a quarter?', '_id': 'chat-1' }, amara, false);

    const [ cut, complete ] = mocks.insert.mock.calls.map(([ doc ]) => doc.conversations.at(-1));
    expect(reply.truncated).toBe(true);
    expect(cut.truncated).toBe(true);
    expect(complete).not.toHaveProperty('truncated');
  });

  it('records the provider that answered', async () => {
    mocks.providerClient.mockResolvedValue({ 'name': 'deepseek', 'client': {}, 'model': 'model-test' });

    await chat({ 'content': 'And a third?', '_id': 'chat-1', 'aiProvider': { 'name': 'deepseek' } }, amara, false);

    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({ 'aiProvider': 'deepseek' }));
  });

  it('cuts the title to 60 characters without splitting an emoji', async () => {
    await chat({ 'content': `${'a'.repeat(58)}😀 and what comes after` }, amara, false);

    expect(mocks.insert.mock.lastCall?.[0].title).toEqual(`${'a'.repeat(58)}😀…`);
  });
});

describe('chat copying a share', () => {
  const sharedChat = {
    'title': 'Fractions',
    'turns': [ { 'query': 'What is a half?', 'response': 'One of two equal parts.' } ],
    'totalTurns': 1,
    'live': false,
    'sharedDate': 1
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSharedChat.mockResolvedValue(sharedChat);
    mocks.insert.mockResolvedValue({ 'id': 'chat-2', 'rev': '1-a' });
    mocks.aiChat.mockResolvedValue({ 'text': 'One of three equal parts.', 'citations': [] });
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'client': {}, 'model': 'model-test' });
  });

  it('saves the reader\'s own conversation holding the shared turns, its title and where it came from', async () => {
    await chat({ 'content': 'And a third?', 'shareId': 'share-1' }, amara, false);

    expect(mocks.getSharedChat).toHaveBeenCalledWith('share-1', amara);
    expect(mocks.aiChat.mock.lastCall?.[0]).toEqual([
      { 'role': 'user', 'content': 'What is a half?' },
      { 'role': 'assistant', 'content': 'One of two equal parts.' },
      { 'role': 'user', 'content': 'And a third?' }
    ]);
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenCalledOnce();
    const saved = mocks.insert.mock.lastCall?.[0];
    expect(saved).toMatchObject({ 'user': 'amara', 'title': 'Fractions', 'forkedFrom': { 'shareId': 'share-1', 'turns': 1 } });
    expect(saved).not.toHaveProperty('_id');
    expect(saved.conversations).toEqual([
      expect.objectContaining({ 'id': expect.any(String), 'query': 'What is a half?', 'response': 'One of two equal parts.' }),
      expect.objectContaining({ 'query': 'And a third?', 'response': 'One of three equal parts.' })
    ]);
  });

  it('answers a share the reader cannot read with 404 before asking the provider', async () => {
    mocks.getSharedChat.mockResolvedValue(undefined);

    await expect(chat({ 'content': 'And a third?', 'shareId': 'share-1' }, amara, false))
      .rejects.toMatchObject({ 'statusCode': 404 });
    expect(mocks.aiChat).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('counts the shared turns toward the turn limit', async () => {
    mocks.getSharedChat.mockResolvedValue({ ...sharedChat, 'turns': Array(40).fill(sharedChat.turns[0]), 'totalTurns': 40 });

    await expect(chat({ 'content': 'One more?', 'shareId': 'share-1' }, amara, false))
      .rejects.toMatchObject({ 'statusCode': 409, 'code': 'conversation_turn_limit' });
    expect(mocks.aiChat).not.toHaveBeenCalled();
  });

  it('continues the member\'s own conversation once it has an id, whatever share it came from', async () => {
    mocks.get.mockResolvedValue({ ...brianConversation, 'user': 'amara' });

    await chat({ 'content': 'And a quarter?', '_id': 'chat-1', 'shareId': 'share-1' }, amara, false);

    expect(mocks.getSharedChat).not.toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({ '_id': 'chat-1' }));
  });
});

describe('team chats', () => {
  const teamConversation = { ...brianConversation, 'teamId': 'team-1' };
  const membership = { 'docs': [ { 'teamId': 'team-1' } ] };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.get.mockResolvedValue(teamConversation);
    mocks.findTeams.mockResolvedValue(membership);
    mocks.insert.mockResolvedValue({ 'id': 'chat-1', 'rev': '2-b' });
    mocks.aiChat.mockResolvedValue({ 'text': 'One of three equal parts.', 'citations': [] });
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'client': {}, 'model': 'model-test' });
  });

  it('starts a chat owned by the team, recording who started it and who sent the turn', async () => {
    await chat({ 'content': 'Hello', 'teamId': 'team-1' }, amara, false);

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      'user': 'amara', 'teamId': 'team-1', 'conversations': [ expect.objectContaining({ 'user': 'amara', 'query': 'Hello' }) ]
    }));
  });

  it('lets any member add a turn under their own name, and keeps the chat with its team', async () => {
    await chat({ 'content': 'And a third?', '_id': 'chat-1', 'teamId': 'team-2' }, amara, false);

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      'user': 'brian',
      'teamId': 'team-1',
      'conversations': [ teamConversation.conversations[0], expect.objectContaining({ 'user': 'amara' }) ]
    }));
  });

  it('refuses a query operator in place of a team id', async () => {
    await expect(chat({ 'content': 'Hello', 'teamId': { '$gt': null } as any }, amara, false)).rejects.toMatchObject({ 'statusCode': 403 });
    expect(mocks.findTeams).not.toHaveBeenCalled();
  });

  it('refuses non-members before asking the provider, the member who started the chat included', async () => {
    mocks.findTeams.mockResolvedValue({ 'docs': [] });

    await expect(chat({ 'content': 'Hello', 'teamId': 'team-1' }, amara, false)).rejects.toMatchObject({ 'statusCode': 403 });
    await expect(chat({ 'content': 'Hello', '_id': 'chat-1' }, { 'name': 'brian', 'roles': [] }, false))
      .rejects.toMatchObject({ 'statusCode': 403 });
    expect(mocks.aiChat).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('keeps both turns when two members send at once', async () => {
    const [ first ] = teamConversation.conversations;
    const teammateTurn = { 'id': '2', 'user': 'brian', 'query': 'And a quarter?', 'response': 'One of four.' };
    mocks.get.mockResolvedValueOnce(teamConversation)
      .mockResolvedValueOnce({ ...teamConversation, '_rev': '2-b', 'conversations': [ first, teammateTurn ] });
    mocks.insert.mockRejectedValueOnce({ 'statusCode': 409 });

    await chat({ 'content': 'And a third?', '_id': 'chat-1' }, amara, false);

    expect(mocks.insert).toHaveBeenLastCalledWith(expect.objectContaining({
      '_rev': '2-b', 'conversations': [ first, teammateTurn, expect.objectContaining({ 'user': 'amara' }) ]
    }));
  });

  it('names no sender on a personal chat\'s turns', async () => {
    await chat({ 'content': 'Hello' }, amara, false);

    expect(mocks.insert.mock.lastCall?.[0]).not.toHaveProperty('teamId');
    expect(mocks.insert.mock.lastCall?.[0].conversations[0]).not.toHaveProperty('user');
    expect(mocks.findTeams).not.toHaveBeenCalled();
  });
});

describe('chat prompts', () => {
  const instructions = () => mocks.aiChat.mock.lastCall?.[2];
  const step = { 'type': 'coursestep', 'data': 'Fractions: halves and thirds' };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.promptProfiles = { 'general_chat': 'GENERAL PROMPT', 'course_help': 'COURSE PROMPT' };
    mocks.insert.mockResolvedValue({ 'id': 'chat-1', 'rev': '1-a' });
    mocks.aiChat.mockResolvedValue({ 'text': 'What have you tried so far?', 'citations': [] });
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'client': {}, 'model': 'model-test' });
  });

  it('coaches a course step chat and answers a general one', async () => {
    await chat({ 'content': 'Which of these is a third?', 'context': step }, amara, false);
    expect(instructions()).toEqual('COURSE PROMPT');

    await chat({ 'content': 'Hello', 'context': '' }, amara, false);
    expect(instructions()).toEqual('GENERAL PROMPT');
  });

  it('keeps coaching when the step chat continues without resending its context', async () => {
    mocks.get.mockResolvedValue({ ...brianConversation, 'user': 'amara', 'context': step });

    await chat({ 'content': 'Is it the second one?', '_id': 'chat-1' }, amara, false);

    expect(instructions()).toEqual('COURSE PROMPT');
  });

  it('gives a step chat the general prompt until a manager saves a course prompt', async () => {
    mocks.promptProfiles = { 'general_chat': 'GENERAL PROMPT', 'course_help': '' };

    await chat({ 'content': 'Which of these is a third?', 'context': step }, amara, false);

    expect(instructions()).toEqual('GENERAL PROMPT');
  });
});
