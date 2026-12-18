import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { NewsService } from './news.service';

describe('NewsService reaction saves', () => {
  const setup = () => {
    const saveResult = new Subject<any>();
    const savedDoc = {
      _id: 'voice-1', _rev: '2-rev', user: { _id: 'author' }, reactions: { '👍': [ 'reader' ] }
    };
    const couchService = {
      updateDocument: vi.fn(() => saveResult),
      findAll: vi.fn(() => of([ savedDoc ])),
      findAttachmentsByIds: vi.fn(() => of([]))
    };
    const messages = { showAlert: vi.fn() };
    const service = new NewsService(couchService as any, {} as any, {} as any, messages as any, {} as any);
    const newsUpdated = vi.fn();
    service.newsUpdated$.subscribe(newsUpdated);
    return { service, saveResult, savedDoc, couchService, messages, newsUpdated };
  };

  it('publishes fresh news after a successful save and preserves the revision response', () => {
    const { service, saveResult, savedDoc, couchService, newsUpdated, messages } = setup();
    const newsDoc = { ...savedDoc, _rev: '1-rev' };
    const next = vi.fn();
    service.saveReaction(newsDoc).subscribe(next);

    expect(couchService.updateDocument).toHaveBeenCalledWith('news', newsDoc);
    expect(newsUpdated).not.toHaveBeenCalled();

    const response = { ok: true, id: newsDoc._id, rev: '2-rev' };
    saveResult.next(response);
    saveResult.complete();

    expect(next).toHaveBeenCalledWith(response);
    expect(newsUpdated).toHaveBeenCalledOnce();
    expect(newsUpdated.mock.calls[0][0][0].doc).toBe(savedDoc);
    expect(messages.showAlert).not.toHaveBeenCalled();
  });

  it('refreshes stale news on a revision conflict and propagates the original error', () => {
    const { service, saveResult, savedDoc, newsUpdated, messages } = setup();
    const error = { status: 409 };
    const onError = vi.fn();
    service.saveReaction({ ...savedDoc, _rev: '1-rev' }).subscribe({ error: onError });

    saveResult.error(error);

    expect(newsUpdated).toHaveBeenCalledOnce();
    expect(newsUpdated.mock.calls[0][0][0].doc).toBe(savedDoc);
    expect(onError).toHaveBeenCalledWith(error);
    expect(messages.showAlert).toHaveBeenCalledWith('There was a problem saving your reaction.');
  });

  it('reports other failures without publishing a successful update', () => {
    const { service, saveResult, savedDoc, couchService, newsUpdated, messages } = setup();
    const error = { status: 500 };
    const onError = vi.fn();
    service.saveReaction(savedDoc).subscribe({ error: onError });

    saveResult.error(error);

    expect(couchService.findAll).not.toHaveBeenCalled();
    expect(newsUpdated).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(error);
    expect(messages.showAlert).toHaveBeenCalledWith('There was a problem saving your reaction.');
  });
});

describe('NewsService avatar metadata', () => {
  const service = new NewsService({} as any, {} as any, {} as any, {} as any, {} as any);
  const user = { _id: 'org.couchdb.user:ann', planetCode: 'community-a', _attachments: { img: { digest: 'md5-snapshot' } } };

  it('prefers the replicated attachment over the snapshot in the post', () => {
    const attachments = new Map([ [ 'org.couchdb.user:ann@community-a', { _attachments: { img: { digest: 'md5-current' } } } ] ]);

    expect(service.findAvatarAttachment(user, attachments)).toEqual({ digest: 'md5-current' });
  });

  it('finds an associated author\'s photo under its home account', () => {
    const author = { _id: 'org.couchdb.user:admin@community', planetCode: 'community' };
    const attachments = new Map([ [ 'org.couchdb.user:admin@community', { _attachments: { img: { digest: 'md5-home' } } } ] ]);

    expect(service.findAvatarAttachment(author, attachments)).toEqual({ digest: 'md5-home' });
  });

  it('falls back to the snapshot in the post when nothing was replicated', () => {
    expect(service.findAvatarAttachment(user, new Map())).toEqual({ digest: 'md5-snapshot' });
  });
});

describe('NewsService failed loads', () => {
  const voice = { _id: 'voice-1', user: { _id: 'ann', planetCode: 'community-a', _attachments: { img: { digest: 'md5-snapshot' } } } };
  const setup = () => {
    const couchService = { findAll: vi.fn((): any => of([ voice ])), findAttachmentsByIds: vi.fn((): any => of([])) };
    const messages = { showAlert: vi.fn() };
    const service = new NewsService(couchService as any, {} as any, {} as any, messages as any, {} as any);
    const newsUpdated = vi.fn();
    service.newsUpdated$.subscribe(newsUpdated);
    return { service, couchService, messages, newsUpdated };
  };

  it('alerts and emits null, then publishes the next load that works', () => {
    const { service, couchService, messages, newsUpdated } = setup();
    couchService.findAll.mockReturnValueOnce(throwError({ status: 500 }));

    service.requestNews();
    expect(newsUpdated.mock.calls).toEqual([ [ null ] ]);
    expect(messages.showAlert).toHaveBeenCalledOnce();

    service.requestNews();
    expect(newsUpdated.mock.calls[1][0].map(item => item._id)).toEqual([ 'voice-1' ]);
    expect(messages.showAlert).toHaveBeenCalledOnce();
  });

  it('shows voices with the avatar in the post when the avatar lookup fails', () => {
    const { service, couchService, messages, newsUpdated } = setup();
    couchService.findAttachmentsByIds.mockReturnValue(throwError({ status: 500 }));

    service.requestNews();

    expect(newsUpdated.mock.calls[0][0][0]).toMatchObject({ _id: 'voice-1', avatarAttachment: { digest: 'md5-snapshot' } });
    expect(messages.showAlert).not.toHaveBeenCalled();
  });
});

describe('NewsService shared chats', () => {
  it('leaves out chat voices that copied the whole conversation', () => {
    const user = { _id: 'org.couchdb.user:ann', planetCode: 'community-a' };
    const voices = [
      { _id: 'link', user, chat: true, news: { shareId: 'share-1', title: 'Fractions' } },
      { _id: 'snapshot', user, chat: true, news: { _id: 'chat-1', conversations: [ { query: 'q', response: 'r' } ] } },
      { _id: 'plain', user, message: 'Hello' }
    ];
    const couchService = { findAll: vi.fn(() => of(voices)), findAttachmentsByIds: vi.fn(() => of([])) };
    const service = new NewsService(couchService as any, {} as any, {} as any, {} as any, {} as any);
    const newsUpdated = vi.fn();
    service.newsUpdated$.subscribe(newsUpdated);

    service.requestNews({ selectors: {}, viewId: 'community-a' });

    expect(newsUpdated.mock.calls[0][0].map(item => item._id)).toEqual([ 'link', 'plain' ]);
  });
});

describe('NewsService deleting a shared chat', () => {
  const setup = () => {
    const couchService = {
      datePlaceholder: 'now',
      post: vi.fn(() => of({ docs: [] })),
      updateDocument: vi.fn(() => of({ ok: true })),
      findAll: vi.fn(() => of([])),
      findAttachmentsByIds: vi.fn(() => of([]))
    };
    const userService = { get: () => ({ name: 'ann' }) };
    const stateService = { configuration: { code: 'community-a', parentCode: 'nation-a' } };
    const aiChatService = { stopSharing: vi.fn((): any => of(undefined)) };
    const messages = { showMessage: vi.fn() };
    const service = new NewsService(couchService as any, stateService as any, userService as any, messages as any, aiChatService as any);
    return { service, couchService, aiChatService };
  };
  const chatVoice = (name: string, viewIn = [ { _id: 'community-a@nation-a', section: 'community' } ]) => ({
    _id: 'voice-1', _rev: '1-a', chat: true, news: { shareId: 'share-1', title: 'Fractions' }, user: { name }, message: '', viewIn
  });

  it('stops the share before the author\'s voice is deleted, and keeps the voice if it can\'t', () => {
    const { service, couchService, aiChatService } = setup();
    const onError = vi.fn();

    service.deleteNews(chatVoice('ann'), 'community-a@nation-a').subscribe();
    expect(aiChatService.stopSharing).toHaveBeenCalledWith('share-1');
    expect(couchService.updateDocument).toHaveBeenCalledWith('news', expect.objectContaining({ _deleted: true }));

    couchService.updateDocument.mockClear();
    aiChatService.stopSharing.mockReturnValueOnce(throwError(() => ({ status: 502 })));
    service.deleteNews(chatVoice('ann'), 'community-a@nation-a').subscribe({ error: onError });
    expect(onError).toHaveBeenCalled();
    expect(couchService.updateDocument).not.toHaveBeenCalled();

    aiChatService.stopSharing.mockReturnValueOnce(throwError(() => ({ status: 404 })));
    service.deleteNews(chatVoice('ann'), 'community-a@nation-a').subscribe();
    expect(couchService.updateDocument).toHaveBeenCalledOnce();
  });

  it('keeps the share while the voice stays in another view, or when someone else deletes it', () => {
    const { service, aiChatService } = setup();
    const twoViews = [ { _id: 'community-a@nation-a', section: 'community' }, { _id: 'team-1', section: 'teams' } ];

    service.deleteNews(chatVoice('ann', twoViews), 'team-1').subscribe();
    service.deleteNews(chatVoice('manager'), 'community-a@nation-a').subscribe();

    expect(aiChatService.stopSharing).not.toHaveBeenCalled();
  });
});

describe('NewsService delete', () => {
  const setup = ({ replies = [], docs = [] }: { replies?: any[], docs?: any[] } = {}) => {
    const couchService = {
      datePlaceholder: 'now',
      post: vi.fn((_db: string, _query: any) => of({ docs: replies })),
      updateDocument: vi.fn((_db: string, _doc: any) => of({ ok: true })),
      findAll: vi.fn(() => of(docs)),
      findAttachmentsByIds: vi.fn(() => of([]))
    };
    const stateService = { configuration: { code: 'planet-1', parentCode: 'nation-1' } };
    const userService = { get: () => ({ name: 'admin' }) };
    const service = new NewsService(
      couchService as any, stateService as any, userService as any, { showMessage: vi.fn() } as any, {} as any
    );
    return { service, couchService };
  };
  const voice = {
    _id: 'news-1', _rev: '1-rev', user: { name: 'ann' }, message: 'Hello', images: [ { resourceId: 'img' } ], labels: [ 'Event' ],
    reactions: { '👍': [ 'bob' ] }, chat: true, news: { conversations: [] }, _attachments: { 'photo.png': { stub: true } },
    viewIn: [ { _id: 'planet-1', section: 'community' } ], time: 1, updatedDate: 1
  };

  it('asks CouchDB for replies and keeps a voice that has one as a placeholder', () => {
    const { service, couchService } = setup({ replies: [ { _id: 'reply-1' } ] });
    const isPlaceholder = vi.fn();

    service.deleteNews(voice, 'planet-1').subscribe(isPlaceholder);

    expect(couchService.post.mock.calls[0])
      .toEqual([ 'news/_find', expect.objectContaining({ selector: { replyTo: 'news-1' }, limit: 1 }) ]);
    const saved = couchService.updateDocument.mock.calls[0][1];
    expect(saved).toMatchObject({ _id: 'news-1', _rev: '1-rev', user: { name: 'ann' }, viewIn: voice.viewIn, message: '', images: [],
      deletedDate: 'now', updatedDate: 1 });
    expect(saved).not.toHaveProperty('_deleted');
    [ 'labels', 'reactions', 'chat', 'news', '_attachments' ].forEach(key => expect(saved).not.toHaveProperty(key));
    expect(isPlaceholder).toHaveBeenCalledWith(true);
  });

  it('deletes a voice without replies outright, leaving no content in the deletion', () => {
    const { service, couchService } = setup();
    const isPlaceholder = vi.fn();

    service.deleteNews(voice, 'planet-1').subscribe(isPlaceholder);

    const saved = couchService.updateDocument.mock.calls[0][1];
    expect(saved).toMatchObject({ _id: 'news-1', _deleted: true, message: '', viewIn: voice.viewIn });
    [ 'labels', 'reactions', 'chat', 'news', '_attachments' ].forEach(key => expect(saved).not.toHaveProperty(key));
    expect(isPlaceholder).toHaveBeenCalledWith(false);
  });

  it('writes nothing when the reply lookup fails', () => {
    const { service, couchService } = setup();
    couchService.post.mockReturnValue(throwError(() => ({ status: 500 })));
    const onError = vi.fn();

    service.deleteNews(voice, 'planet-1').subscribe({ error: onError });

    expect(onError).toHaveBeenCalled();
    expect(couchService.updateDocument).not.toHaveBeenCalled();
  });

  it('only removes this view when the voice is shown elsewhere too', () => {
    const { service, couchService } = setup({ replies: [ { _id: 'reply-1' } ] });
    const shared = { ...voice, viewIn: [ ...voice.viewIn, { _id: 'team-1', section: 'teams' } ] };

    service.deleteNews(shared, 'planet-1').subscribe();

    expect(couchService.post).not.toHaveBeenCalled();
    const saved = couchService.updateDocument.mock.calls[0][1];
    expect(saved.viewIn).toEqual([ { _id: 'team-1', section: 'teams' } ]);
    expect(saved.message).toBe('Hello');
    expect(saved).not.toHaveProperty('deletedDate');
  });

  it('hides placeholders whose replies are all gone', () => {
    const { service } = setup({ docs: [
      { _id: 'kept', deletedDate: 2, user: {} },
      { _id: 'reply', replyTo: 'kept', user: {} },
      { _id: 'empty', deletedDate: 2, user: {} }
    ] });
    const newsUpdated = vi.fn();
    service.newsUpdated$.subscribe(newsUpdated);

    service.requestNews({ selectors: {}, viewId: 'planet-1' });

    expect(newsUpdated.mock.calls[0][0].map(item => item._id)).toEqual([ 'kept', 'reply' ]);
  });

  it('hides a chain of placeholders once no live reply is left under it, and keeps it while one is', () => {
    const chain = [ { _id: 'a', deletedDate: 2, user: {} }, { _id: 'b', replyTo: 'a', deletedDate: 2, user: {} } ];
    const emptied = setup({ docs: chain });
    const live = setup({ docs: [ ...chain, { _id: 'c', replyTo: 'b', user: {} } ] });
    const emptiedUpdated = vi.fn();
    const liveUpdated = vi.fn();
    emptied.service.newsUpdated$.subscribe(emptiedUpdated);
    live.service.newsUpdated$.subscribe(liveUpdated);

    emptied.service.requestNews({ selectors: {}, viewId: 'planet-1' });
    live.service.requestNews({ selectors: {}, viewId: 'planet-1' });

    expect(emptiedUpdated.mock.calls[0][0]).toEqual([]);
    expect(liveUpdated.mock.calls[0][0].map(item => item._id)).toEqual([ 'a', 'b', 'c' ]);
  });
});
