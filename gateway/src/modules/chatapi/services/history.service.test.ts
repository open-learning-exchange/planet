import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ 'find': vi.fn(), 'get': vi.fn(), 'insert': vi.fn(), 'list': vi.fn(), 'findTeams': vi.fn() }));

vi.mock('../../../config/couch.config', () => ({
  'chatDB': mocks,
  'teamsDB': { 'find': mocks.findTeams },
  'couchBaseUrl': 'http://couchdb:5984',
  'resourceDB': {}
}));
vi.mock('../../../services/config.service', () => ({ 'getConfiguration': async () => ({ 'code': 'planet-a' }) }));

import { chatUsage, conversationChange, getConversation, listConversations, updateConversation } from './history.service';

const amara = { 'name': 'amara', 'roles': [ 'learner' ] };
const share = { 'id': 'share-1', 'audience': { 'type': 'community' }, 'sharedDate': 1 };
const brianConversation = {
  '_id': 'chat-1',
  '_rev': '1-a',
  'user': 'brian',
  'title': 'Fractions',
  'createdDate': 1,
  'conversations': [ { 'id': '1', 'query': 'What is a half?', 'response': 'One of two equal parts.' } ]
};
const brian = { 'name': 'brian', 'roles': [ 'learner' ] };
const teamConversation = { ...brianConversation, 'teamId': 'team-1' };

describe('chat history', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insert.mockResolvedValue({ 'id': 'chat-1', 'rev': '2-b' });
  });

  it('lists every conversation of the session member, page by page, without their team chats', async () => {
    const personal = { 'user': 'amara', 'teamId': { '$exists': false } };
    const fullPage = Array.from({ 'length': 1000 }, (value, index) => ({ '_id': `chat-${index}`, 'user': 'amara' }));
    mocks.find
      .mockResolvedValueOnce({ 'docs': fullPage, 'bookmark': 'page-2' })
      .mockResolvedValueOnce({ 'docs': [ { '_id': 'chat-last', 'user': 'amara' } ], 'bookmark': 'page-3' });

    const conversations = await listConversations(amara);

    expect(conversations).toHaveLength(1001);
    expect(mocks.find).toHaveBeenNthCalledWith(1, expect.objectContaining({ 'selector': personal }));
    expect(mocks.find).toHaveBeenNthCalledWith(2, expect.objectContaining({ 'selector': personal, 'bookmark': 'page-2' }));
  });

  it('answers another member\'s conversation as missing and never writes it', async () => {
    mocks.get.mockResolvedValue(brianConversation);

    expect(await getConversation('chat-1', amara)).toBeUndefined();
    expect(await updateConversation('chat-1', amara, { 'title': 'Mine now' })).toBeUndefined();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('opens a team chat to the team\'s members only, whoever started it', async () => {
    mocks.find.mockResolvedValue({ 'docs': [ teamConversation ] });
    mocks.get.mockResolvedValue(teamConversation);

    mocks.findTeams.mockResolvedValue({ 'docs': [ { 'teamId': 'team-1' } ] });
    expect(await listConversations(amara, 'team-1')).toEqual([ teamConversation ]);
    expect(mocks.find).toHaveBeenCalledWith(expect.objectContaining({ 'selector': { 'teamId': 'team-1' } }));
    expect(mocks.findTeams).toHaveBeenCalledWith(expect.objectContaining({
      'selector': expect.objectContaining({ 'docType': 'membership', 'teamId': 'team-1' })
    }));
    expect(await updateConversation('chat-1', amara, { 'title': 'Halves' })).toMatchObject({ 'title': 'Halves', 'teamId': 'team-1' });

    mocks.findTeams.mockResolvedValue({ 'docs': [] });
    await expect(listConversations(brian, 'team-1')).rejects.toMatchObject({ 'statusCode': 403 });
    expect(await getConversation('chat-1', brian)).toBeUndefined();
    expect(await updateConversation('chat-1', brian, { 'title': 'Mine' })).toBeUndefined();
    expect(mocks.find).toHaveBeenCalledTimes(1);
    expect(mocks.insert).toHaveBeenCalledTimes(1);
  });

  it('renames on top of the stored document and its current revision', async () => {
    mocks.get.mockResolvedValue({ ...brianConversation, 'user': 'amara', 'shares': [ share ] });

    const renamed = await updateConversation('chat-1', amara, { 'title': 'Halves' });

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      '_rev': '1-a',
      'title': 'Halves',
      'shares': [ share ],
      'conversations': brianConversation.conversations
    }));
    expect(renamed?._rev).toEqual('2-b');
  });

  it('changes only the title', () => {
    expect(conversationChange({ 'title': 'Halves', 'user': 'brian' })).toEqual({ 'title': 'Halves' });
    expect(conversationChange({ 'title': '  ' })).toBeUndefined();
    expect(conversationChange({ 'shared': true })).toBeUndefined();
  });

  it('gives managers one row per conversation without the turns', async () => {
    mocks.list.mockResolvedValue({ 'rows': [
      { 'id': '_design/user-index', 'doc': { '_id': '_design/user-index', 'language': 'query' } },
      {
        'id': 'chat-1',
        'doc': { ...brianConversation, 'aiProvider': 'openai', 'context': { 'resource': { 'attachments': { 'a.pdf': {} } } } }
      }
    ] });

    expect(await chatUsage()).toEqual([ {
      '_id': 'chat-1',
      'user': 'brian',
      'createdDate': 1,
      'aiProvider': 'openai',
      'shared': false,
      'turns': 1,
      'hasAttachments': true
    } ]);
  });

  it('counts only the member\'s own turns in a copy of a shared chat', async () => {
    const turn = brianConversation.conversations[0];
    mocks.list.mockResolvedValue({ 'rows': [ {
      'id': 'chat-2',
      'doc': { ...brianConversation, 'conversations': [ turn, turn, turn ], 'forkedFrom': { 'shareId': 'share-1', 'turns': 2 } }
    } ] });

    expect((await chatUsage())[0].turns).toBe(1);
  });
});
