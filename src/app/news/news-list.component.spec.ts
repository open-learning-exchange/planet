import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';

import { NewsListComponent } from './news-list.component';

const createComponent = (items: any[] = []) => {
  const component = Object.create(NewsListComponent.prototype) as any;
  component.items = items;
  component.filteredItems = items;
  component.itemsById = new Map<string, any>(items.map(item => [ item._id, item ]));
  component.availableLabels = [];
  component.selectedLabel = '';
  component.messageSearch = '';
  component.messageSearch$ = new Subject<string>();
  component.viewableBy = 'community';
  component.replyViewing = { _id: 'root' };
  component.replyObject = {};
  component.displayedItems = [];
  component.pageIndex = 0;
  component.pageSize = 10;
  component.pageEnd = { root: 10 };
  component.viewChange = { emit: vi.fn() };
  component.unreadReplyIds = new Set<string>();
  component.userService = { notificationStateChange$: new Subject<void>(), userChange$: new Subject<void>() };
  component.notificationsService = {
    getUnreadReplyIds$: vi.fn().mockReturnValue(of([])),
    markReplyNotificationsAsRead: vi.fn()
  };
  component.newsService = { postSharedWithCommunity: () => true, requestNews: vi.fn() };
  component.dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
  component.challengesProgressService = { record: vi.fn().mockReturnValue(of(false)) };
  component.chatPreviews = {};
  component.freshChatPreviews = new Set<string>();
  return component;
};

afterEach(() => vi.useRealTimers());

describe('NewsListComponent reply form', () => {
  it('checks the session and opens one form for replies requested while the check is pending', () => {
    const component = createComponent();
    const auth = new Subject<boolean>();
    const closed = new Subject<void>();
    const openDialogsForm = vi.fn(() => ({ afterClosed: () => closed }));
    const checkAuthenticationStatus = vi.fn().mockReturnValueOnce(auth).mockReturnValue(of(true));
    component.authGuard = { checkAuthenticationStatus };
    component.dialogGuard = new DialogGuardService({ start: vi.fn(), stop: vi.fn() } as any);
    component.dialogsFormService = { openDialogsForm };
    const reply = { title: 'Reply', placeholder: 'Your message', news: { replyTo: 'root', viewIn: [] } };

    component.openUpdateDialog(reply);
    component.openUpdateDialog(reply);
    auth.next(true);

    expect(checkAuthenticationStatus).toHaveBeenCalledOnce();
    expect(openDialogsForm).toHaveBeenCalledOnce();

    closed.next();
    component.openUpdateDialog(reply);

    expect(openDialogsForm).toHaveBeenCalledTimes(2);
  });

  const submitForm = (news: any, viewableId: string) => {
    const component = createComponent();
    const openDialogsForm = vi.fn(() => ({ afterClosed: () => new Subject<void>() }));
    component.viewableId = viewableId;
    component.authGuard = { checkAuthenticationStatus: vi.fn().mockReturnValue(of(true)) };
    component.dialogGuard = new DialogGuardService({ start: vi.fn(), stop: vi.fn() } as any);
    component.dialogsFormService = { openDialogsForm };
    component.postNews = vi.fn();
    component.openUpdateDialog({ title: 'Edit', placeholder: 'Your message', news });
    const { onSubmit } = (openDialogsForm.mock.calls[0] as any[])[3];
    onSubmit({ message: 'edited' }, undefined, {});
    return component.postNews.mock.calls[0][0];
  };

  const viewIn = [
    { _id: 'team-1', section: 'teams' },
    { _id: 'planet-1', section: 'community', sharedDate: 1 }
  ];

  it('keeps every view and share date when a shared voice is edited', () => {
    expect(submitForm({ _id: 'voice-1', viewIn }, 'team-1').viewIn).toEqual(viewIn);
  });

  it('gives a reply to a shared voice only the view it was written in, without the share date', () => {
    expect(submitForm({ replyTo: 'voice-1', viewIn }, 'planet-1').viewIn).toEqual([ { _id: 'planet-1', section: 'community' } ]);
  });
});

describe('NewsListComponent labels', () => {
  it('handles label removal from a legacy post without a labels array', () => {
    const component = createComponent();
    component.newsService = { postNews: vi.fn().mockReturnValue(of({})) };
    const news = { _id: 'news-1' };

    component.changeLabels({ news, label: 'Event', action: 'remove' });

    expect(component.newsService.postNews).toHaveBeenCalledWith(
      { ...news, labels: [] },
      'Label removed'
    );
  });

  it('stores a colored custom label by name only', () => {
    const component = createComponent();
    component.customLabels = [ { name: 'Meeting', color: '#e1bee7' } ];
    component.newsService = { postNews: vi.fn().mockReturnValue(of({})) };
    const news = { _id: 'news-1', labels: [ 'legacy-label' ] };

    component.changeLabels({ news, label: 'Meeting', action: 'add' });

    expect(component.newsService.postNews).toHaveBeenCalledWith(
      { ...news, labels: [ 'legacy-label', 'Meeting' ] },
      'Label added'
    );
  });

  it('collects labels from posts and leaves out the feed viewing them', () => {
    const component = createComponent();
    component.viewableId = 'team-1';

    const labels = component.getAvailableLabels([
      { doc: { labels: [ 'Frontend', 'Bug' ] } },
      { doc: { viewIn: [ { _id: 'team-1', name: 'Our Team' }, { _id: 'team-2', name: 'Leadership' } ] } },
      { doc: { chat: true } }
    ]);

    expect(labels).toContain('Frontend');
    expect(labels).toContain('Bug');
    expect(labels).toContain('Leadership');
    expect(labels).toContain('shared chat');
    expect(labels).not.toContain('Our Team');
  });

  it('precomputes group label names for case-insensitive icon lookup', () => {
    const component = createComponent();
    component.getAvailableLabels([ { doc: { labels: [], viewIn: [ { name: 'Team Events' } ] } } ]);

    expect(component.getLabelIcon('team events')).toBe('groups');
    expect(component.getLabelIcon('shared chat')).toBe('question_answer');
    expect(component.getLabelIcon('Frontend')).toBe('label_important');
  });

  it('selects a label from a post chip and clears it when that label is removed', () => {
    const component = createComponent([
      { _id: 'a', doc: { message: 'Need help with CSS', labels: [ 'help' ] } },
      { _id: 'b', doc: { message: 'Frontend refactor', labels: [ 'frontend' ] } }
    ]);
    component.availableLabels = [ 'help', 'frontend' ];
    component.readOnly = true;

    component.changeLabels({ news: {}, label: 'help', action: 'select' });

    expect(component.selectedLabel).toBe('help');
    expect(component.filteredItems.length).toBe(1);

    component.changeLabels({ news: {}, label: 'help', action: 'remove' });

    expect(component.selectedLabel).toBe('');
    expect(component.filteredItems.length).toBe(2);
  });

  it('keeps the filter when an unrelated label is edited', () => {
    const component = createComponent([
      { _id: 'a', doc: { message: 'Need help with CSS', labels: [ 'help' ] } },
      { _id: 'b', doc: { message: 'Frontend refactor', labels: [ 'frontend' ] } }
    ]);
    component.availableLabels = [ 'help', 'frontend' ];
    component.readOnly = true;
    component.changeLabels({ news: {}, label: 'help', action: 'select' });

    component.changeLabels({ news: {}, label: 'frontend', action: 'remove' });

    expect(component.selectedLabel).toBe('help');
    expect(component.filteredItems.length).toBe(1);
  });

  it('filters malformed labels without crashing', () => {
    const component = createComponent([ { _id: 'a', doc: { message: '', labels: [ null, 42, 'Event' ], viewIn: [] } } ]);
    component.selectedLabel = 'event';

    component.applyFilters();

    expect(component.filteredItems).toEqual(component.items);
  });
});

describe('NewsListComponent filtering', () => {
  const thread = () => ([
    { _id: 'root-1', doc: { message: 'Weekly sprint planning' } },
    { _id: 'reply-1', doc: { message: 'I will bring the budget notes', replyTo: 'root-1' } },
    { _id: 'root-2', doc: { message: 'Lunch break discussion' } }
  ]);

  it('matches messages case-insensitively', () => {
    const component = createComponent(thread());
    component.messageSearch = 'SPRINT';

    component.applyFilters();

    expect(component.filteredItems.map(item => item._id)).toEqual([ 'root-1', 'reply-1' ]);
  });

  it('keeps a matching post whole conversation so replies stay reachable', () => {
    const component = createComponent(thread());
    component.messageSearch = 'planning';

    component.applyFilters();

    expect(component.replyObject['root-1'].length).toBe(1);
  });

  it('keeps the root of a matching reply so the thread can be opened', () => {
    const component = createComponent(thread());
    component.messageSearch = 'budget';

    component.applyFilters();

    expect(component.filteredItems.map(item => item._id)).toEqual([ 'root-1', 'reply-1' ]);
  });

  it('climbs nested replies to keep the whole conversation', () => {
    const component = createComponent([
      { _id: 'root-1', doc: { message: 'Weekly sprint planning' } },
      { _id: 'reply-1', doc: { message: 'Notes attached', replyTo: 'root-1' } },
      { _id: 'reply-2', doc: { message: 'the budget line is wrong', replyTo: 'reply-1' } }
    ]);
    component.messageSearch = 'budget';

    component.applyFilters();

    expect(component.filteredItems.map(item => item._id)).toEqual([ 'root-1', 'reply-1', 'reply-2' ]);
  });

  it('does not hang on a reply that points back at itself', () => {
    const component = createComponent([ ...thread(), { _id: 'loop', doc: { message: 'Looping reply', replyTo: 'loop' } } ]);
    component.messageSearch = 'sprint';

    component.applyFilters();

    expect(component.filteredItems.map(item => item._id)).toEqual([ 'root-1', 'reply-1' ]);
  });

  it('restores the feed as soon as the search is cleared', () => {
    const component = createComponent(thread());
    component.messageSearch = 'sprint';
    component.applyFilters();

    component.clearSearch();

    expect(component.filteredItems.length).toBe(3);
  });

  it('leaves the searched posts unchanged', () => {
    const items = thread();
    const component = createComponent(items);
    component.messageSearch = 'sprint';

    component.applyFilters();

    expect(Object.keys(items[0].doc)).toEqual([ 'message' ]);
  });

  it('explains an empty feed caused by the filters', () => {
    const component = createComponent(thread());

    expect(component.emptyStateLabel).toBe('No Voices available.');

    component.messageSearch = 'nothing matches this';

    expect(component.emptyStateLabel).toBe('No Voices match your filters.');
  });

  it('marks only the newest visible root as the latest message', () => {
    const items: any[] = thread();
    const component = createComponent(items);
    component.messageSearch = 'lunch';

    component.applyFilters();

    expect(items[2].latestMessage).toBe(true);

    component.messageSearch = '';
    component.applyFilters();

    expect(items[0].latestMessage).toBe(true);
    expect(items[2].latestMessage).toBe(false);
  });

  it('returns to the main conversation when the open thread is filtered away', () => {
    const items = thread();
    const component = createComponent(items);
    component.useReplyRoutes = true;
    component.router = { navigate: vi.fn() };
    component.replyViewing = items[0];
    component.messageSearch = 'lunch';

    component.applyFilters();

    expect(component.replyViewing._id).toBe('root');
    expect(component.viewChange.emit).toHaveBeenCalledWith({ _id: 'root' });
    expect(component.router.navigate).toHaveBeenCalledWith([ '' ]);
  });

  it('clears the filters when a link opens a thread they hide', () => {
    const component = createComponent(thread());
    component.messageSearch = 'lunch';
    component.applyFilters();

    component.filterNewsToShow('root-1');

    expect(component.messageSearch).toBe('');
    expect(component.replyViewing._id).toBe('root-1');
    expect(component.displayedItems.map(item => item._id)).toEqual([ 'reply-1' ]);
  });

  it('drops a keystroke still in flight when the list switches to another feed', () => {
    vi.useFakeTimers();
    const component = createComponent(thread());
    component.router = { events: new Subject() };
    component.route = { firstChild: null, snapshot: { paramMap: { get: () => null } } };
    component.ngOnInit();

    component.messageSearch$.next('sprint');
    component.ngOnChanges({ viewableId: { firstChange: false } });
    vi.advanceTimersByTime(400);

    expect(component.messageSearch).toBe('');
    expect(component.filteredItems.length).toBe(3);
  });

  it('drops the filters when the list switches to another feed', () => {
    const component = createComponent(thread());
    component.viewableId = 'team-2';
    component.messageSearch = 'sprint';
    component.selectedLabel = 'help';

    component.ngOnChanges({ viewableId: { firstChange: false } });

    expect(component.messageSearch).toBe('');
    expect(component.selectedLabel).toBe('');
    expect(component.filteredItems.length).toBe(3);
  });

  it('keeps the current page when only the custom labels change', () => {
    const component = createComponent(thread());
    component.pageIndex = 2;

    component.ngOnChanges({ customLabels: { firstChange: false } as any });

    expect(component.pageIndex).toBe(2);
  });
});

describe('NewsListComponent thread navigation', () => {
  it('returns to the page holding the thread when leaving it', () => {
    vi.useFakeTimers();
    const items = Array.from({ length: 12 }, (_, index) => ({ _id: `root-${index}`, doc: { message: `Post ${index}` } }));
    const component = createComponent(items);
    component.applyFilters();

    component.filterNewsToShow('root-11');
    component.filterNewsToShow('root');

    expect(component.pageIndex).toBe(1);
    expect(component.displayedItems.map(item => item._id)).toEqual([ 'root-10', 'root-11' ]);
  });

});

describe('NewsListComponent voice route', () => {
  it('opens the routed voice once the items arrive', () => {
    vi.useFakeTimers();
    const component = createComponent([]);
    component.route = { firstChild: { snapshot: { paramMap: { get: () => 'root-1' } } } };
    component.initNews();

    component.items = [ { _id: 'root-1', doc: { message: 'Weekly sprint planning' } } ];
    component.ngOnChanges({ items: { previousValue: [], currentValue: component.items, firstChange: false } });

    expect(component.replyViewing._id).toBe('root-1');
  });

  it('opens the voice named in a team page link', () => {
    vi.useFakeTimers();
    const component = createComponent([ { _id: 'root-1', doc: { message: 'Weekly sprint planning' } } ]);
    component.route = { firstChild: null, snapshot: { paramMap: { get: key => key === 'voice' ? 'root-1' : null } } };

    component.initNews();

    expect(component.replyViewing._id).toBe('root-1');
  });
});

describe('NewsListComponent unread replies', () => {
  const thread = () => ([
    { _id: 'root-1', doc: { message: 'Weekly sprint planning' } },
    { _id: 'reply-1', doc: { message: 'I will bring the budget notes', replyTo: 'root-1' } }
  ]);

  it('marks reply notifications read when their thread opens', () => {
    const component = createComponent(thread());
    component.unreadReplyIds = new Set([ 'root-1' ]);

    component.filterNewsToShow('root-1');

    expect(component.notificationsService.markReplyNotificationsAsRead).toHaveBeenCalledWith('root-1');
    expect(component.newsService.requestNews).toHaveBeenCalled();
    expect(component.unreadReplyIds.has('root-1')).toBe(false);
  });

  it('marks an open thread read on the first unread load only', () => {
    vi.useFakeTimers();
    const unreadReplyIds$ = new Subject<string[]>();
    const component = createComponent(thread());
    component.notificationsService.getUnreadReplyIds$ = () => unreadReplyIds$;
    component.router = { events: new Subject() };
    component.route = { firstChild: { snapshot: { paramMap: { get: () => 'root-1' } } } };

    component.ngOnInit();
    unreadReplyIds$.next([ 'root-1', 'root-2' ]);
    unreadReplyIds$.next([ 'root-1', 'root-2' ]);

    expect(component.replyViewing._id).toBe('root-1');
    expect(component.notificationsService.markReplyNotificationsAsRead).toHaveBeenCalledTimes(1);
    expect(component.notificationsService.markReplyNotificationsAsRead).toHaveBeenCalledWith('root-1');
    expect([ ...component.unreadReplyIds ]).toEqual([ 'root-1', 'root-2' ]);
    component.ngOnDestroy();
  });
});

describe('NewsListComponent reply notifications', () => {
  const setup = (url: string, useReplyRoutes: boolean) => {
    const posted$ = new Subject<void>();
    const component = createComponent([ { _id: 'news-1', doc: { _id: 'news-1', user: { name: 'alex' } } } ]);
    component.useReplyRoutes = useReplyRoutes;
    component.router = { url };
    component.newsService = { postNews: () => posted$ };
    component.dialogsLoadingService = { stop: vi.fn() };
    component.notificationsService.sendReplyNotification = vi.fn().mockReturnValue(of({}));
    const dialogRef = { close: vi.fn() };
    return { component, posted$, dialogRef, sendReplyNotification: component.notificationsService.sendReplyNotification };
  };

  it('notifies the author only after the reply is posted', () => {
    const { component, posted$, dialogRef, sendReplyNotification } = setup('/', true);

    component.postNews({ replyTo: 'news-1' }, { message: 'Thanks' }, dialogRef);
    expect(sendReplyNotification).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
    posted$.next();

    expect(dialogRef.close).toHaveBeenCalledOnce();
    expect(sendReplyNotification).toHaveBeenCalledWith(expect.objectContaining({ _id: 'news-1' }), '/voices/news-1', undefined);
    expect(component.challengesProgressService.record).toHaveBeenCalledWith('voice_reply');
  });

  it('links team reply notifications to the replied-to message without the page tab parameters', () => {
    const { component, posted$, dialogRef, sendReplyNotification } = setup('/teams/view/team-1;activeTab=taskTab', false);
    component.viewableBy = 'teams';

    component.postNews({ replyTo: 'news-1' }, { message: 'Thanks' }, dialogRef);
    posted$.next();

    expect(component.challengesProgressService.record).not.toHaveBeenCalled();

    expect(sendReplyNotification).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'news-1' }), '/teams/view/team-1', { voice: 'news-1' }
    );
  });

  it('does not notify when an existing reply is edited', () => {
    const { component, posted$, dialogRef, sendReplyNotification } = setup('/', true);

    component.postNews({ _id: 'reply-1', replyTo: 'news-1' }, { message: 'Edited' }, dialogRef);
    posted$.next();

    expect(sendReplyNotification).not.toHaveBeenCalled();
    expect(component.challengesProgressService.record).not.toHaveBeenCalled();
  });

  it('keeps the dialog open, releases the page and alerts when the save fails', () => {
    const { component, posted$, dialogRef, sendReplyNotification } = setup('/', true);
    component.planetMessageService = { showAlert: vi.fn() };

    component.postNews({ replyTo: 'news-1' }, { message: 'Thanks' }, dialogRef);
    posted$.error(new Error('offline'));

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.dialogsLoadingService.stop).toHaveBeenCalledOnce();
    expect(component.planetMessageService.showAlert).toHaveBeenCalled();
    expect(sendReplyNotification).not.toHaveBeenCalled();
  });
});

describe('NewsListComponent shared chat previews', () => {
  const chatVoice = (id: string) => ({ _id: id, doc: { chat: true, news: { shareId: `share-${id}`, title: id } } });

  it('asks once per page, even when it reloads before the answer, and marks a share left out as unavailable', () => {
    const component = createComponent([ chatVoice('a'), { _id: 'b', doc: { message: 'Hello' } }, chatVoice('c') ]);
    const preview = { title: 'a', turns: [], totalTurns: 1, live: false, sharedDate: 1 };
    const answer = new Subject<any>();
    const sharePreviews = vi.fn().mockReturnValue(answer);
    component.aiChatService = { sharePreviews };

    component.loadPagedItems();
    component.loadPagedItems();
    answer.next({ 'share-a': preview });

    expect(sharePreviews).toHaveBeenCalledOnce();
    expect(sharePreviews).toHaveBeenCalledWith([ 'share-a', 'share-c' ]);
    expect(component.chatPreviews).toEqual({ 'share-a': preview, 'share-c': null });
  });

  it('asks again after the voices refresh, keeping the shown preview until the answer arrives', () => {
    const component = createComponent([ chatVoice('a') ]);
    const preview = { title: 'a', turns: [], totalTurns: 1, live: true, sharedDate: 1 };
    const refreshed = { ...preview, totalTurns: 2 };
    const answer = new Subject<any>();
    component.aiChatService = { sharePreviews: vi.fn().mockReturnValueOnce(of({ 'share-a': preview })).mockReturnValueOnce(answer) };
    component.loadPagedItems();

    component.ngOnChanges({ items: {} as any });

    expect(component.chatPreviews['share-a']).toBe(preview);
    answer.next({ 'share-a': refreshed });
    expect(component.chatPreviews['share-a']).toBe(refreshed);
  });

  it('drops the previews shown to the previous reader when the reader changes', () => {
    const component = createComponent([ chatVoice('a') ]);
    const preview = { title: 'a', turns: [], totalTurns: 1, live: false, sharedDate: 1 };
    component.aiChatService = { sharePreviews: vi.fn().mockReturnValueOnce(of({ 'share-a': preview }))
      .mockReturnValueOnce(throwError(() => new Error('401'))) };
    component.router = { events: new Subject() };
    component.route = { firstChild: null, snapshot: { paramMap: { get: () => null } } };
    component.ngOnInit();
    component.loadPagedItems();

    component.userService.userChange$.next();

    expect(component.chatPreviews).toEqual({});
  });

  it('never shows an answer that was asked for by the previous reader', () => {
    const component = createComponent([ chatVoice('a') ]);
    const preview = { title: 'a', turns: [], totalTurns: 1, live: false, sharedDate: 1 };
    const answer = new Subject<any>();
    const signedOut = throwError(() => ({ status: 401 }));
    component.aiChatService = { sharePreviews: vi.fn().mockReturnValueOnce(answer).mockReturnValueOnce(signedOut) };
    component.router = { events: new Subject() };
    component.route = { firstChild: null, snapshot: { paramMap: { get: () => null } } };
    component.ngOnInit();
    component.loadPagedItems();

    component.userService.userChange$.next();
    answer.next({ 'share-a': preview });

    expect(component.chatPreviews).toEqual({ 'share-a': null });
  });

  it('marks shares unreadable for a signed-out reader instead of asking again', () => {
    const component = createComponent([ chatVoice('a') ]);
    const sharePreviews = vi.fn().mockReturnValue(throwError(() => ({ status: 401 })));
    component.aiChatService = { sharePreviews };

    component.loadPagedItems();
    component.loadPagedItems();

    expect(sharePreviews).toHaveBeenCalledOnce();
    expect(component.chatPreviews).toEqual({ 'share-a': null });
  });

  it('asks again for a page whose request failed', () => {
    const component = createComponent([ chatVoice('a') ]);
    const sharePreviews = vi.fn().mockReturnValueOnce(throwError(() => new Error('gateway down'))).mockReturnValueOnce(of({}));
    component.aiChatService = { sharePreviews };

    component.loadPagedItems();
    component.loadPagedItems();

    expect(sharePreviews).toHaveBeenCalledTimes(2);
  });
});

describe('NewsListComponent community sharing', () => {
  it('names the community and shares only after confirming', () => {
    const component = createComponent();
    component.isMainPostShared = false;
    let dialogData: any;
    const share$ = new Subject<void>();
    component.newsService.shareNews = vi.fn().mockReturnValue(share$);
    component.stateService = { configuration: { name: 'mutugiX1' } };
    component.dialog = { open: vi.fn((_, config) => {
      dialogData = config.data;
      return { close: vi.fn() };
    }) };

    component.shareNews({ news: { _id: 'root' }, local: true });

    expect(dialogData.extraMessage).toContain('Everyone in mutugiX1');
    expect(component.isMainPostShared).toBe(false);

    dialogData.okClick.request.subscribe(dialogData.okClick.onNext);
    share$.next();

    expect(component.isMainPostShared).toBe(true);
  });
});

describe('NewsListComponent delete', () => {
  const setup = (isPlaceholder: boolean) => {
    const voice = { _id: 'news-1', viewIn: [] };
    const component = createComponent([ { _id: 'news-1', doc: voice } ]);
    component.viewableId = 'planet-1';
    component.replyViewing = { _id: 'news-1', doc: voice };
    component.newsService = { deleteNews: vi.fn().mockReturnValue(of(isPlaceholder)) };
    component.deleteDialog = { close: vi.fn() };
    component.showReplies = vi.fn();
    const { request, onNext } = component.deleteNews(voice);
    request.subscribe(onNext);
    return { component, voice };
  };

  it('keeps the thread open on a voice that became a placeholder', () => {
    const { component, voice } = setup(true);

    expect(component.newsService.deleteNews).toHaveBeenCalledWith(voice, 'planet-1', false);
    expect(component.showReplies).not.toHaveBeenCalled();
    expect(component.deleteDialog.close).toHaveBeenCalled();
  });

  it('returns to the feed when the open voice was deleted outright', () => {
    const { component } = setup(false);

    expect(component.showReplies).toHaveBeenCalledWith({ _id: 'root' });
  });
});
