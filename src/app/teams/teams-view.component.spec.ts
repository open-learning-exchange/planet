import { of, Subject, Subscription, throwError } from 'rxjs';
import { vi } from 'vitest';

import { TablesAddDialogComponent } from '@shared/tables/tables-add-dialog.component';

import { TeamsViewComponent } from './teams-view.component';

describe('TeamsViewComponent services page', () => {
  it('stops loading and alerts when the services doc cannot be loaded', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    component.teamDataLoading = true;
    component.teamsService = { ensureServicesDoc: () => throwError({ status: 500 }) };
    component.planetMessageService = { showAlert: vi.fn() };
    component.getMembers = vi.fn();

    component.initServices('local@parent');

    expect(component.teamDataLoading).toBe(false);
    expect(component.planetMessageService.showAlert).toHaveBeenCalled();
    expect(component.getMembers).not.toHaveBeenCalled();
    expect(component.userStatus).toBeUndefined();
  });
});

describe('TeamsViewComponent messages loading', () => {
  const setup = (mode = 'team') => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const newsUpdated$ = new Subject<any>();
    const requestNews = vi.fn();
    Object.assign(component, {
      mode, news: [], newsLoading: true, teamDataLoading: true, visits: {}, userStatus: 'member', onDestroy$: new Subject<void>(),
      newsService: { newsUpdated$, requestNews },
      teamsService: { teamActivity: () => of({}), ensureServicesDoc: () => of({}) },
      couchService: { findAll: () => of([]) },
      reportsService: { groupBy: () => [] },
      userService: { get: () => ({}) },
      planetMessageService: { showAlert: vi.fn() },
      getTeam: () => of(component.team = { _id: 't1' }),
      getMembers: () => of([]),
      setStatus: vi.fn(),
      goBack: vi.fn()
    });
    return { component, newsUpdated$, requestNews };
  };

  it('stops loading when messages fail, and keeps the ones on screen when a refresh fails', () => {
    const { component, newsUpdated$ } = setup();
    component.initTeam('t1');
    expect(component.newsLoading).toBe(true);

    newsUpdated$.next(null);
    expect(component.newsLoading).toBe(false);
    expect(component.news).toEqual([]);

    newsUpdated$.next([ { _id: 'm1', doc: {} } ]);
    newsUpdated$.next(null);
    expect(component.news.map(({ _id }) => _id)).toEqual([ 'm1' ]);
  });

  it('drops the previous team\'s messages when the next team\'s fail', () => {
    const { component, newsUpdated$ } = setup();
    component.initTeam('t1');
    newsUpdated$.next([ { _id: 'm1', doc: {} } ]);

    component.initTeam('t2');
    expect(component.newsLoading).toBe(true);
    newsUpdated$.next(null);

    expect(component.news).toEqual([]);
  });

  it('cancels a pending messages request when the team changes or the page closes', () => {
    const { component, requestNews } = setup();
    const requests = [ new Subscription(), new Subscription() ];
    requestNews.mockReturnValueOnce(requests[0]).mockReturnValueOnce(requests[1]);

    component.initTeam('t1');
    component.initTeam('t2');
    expect(requests.map(({ closed }) => closed)).toEqual([ true, false ]);

    component.ngOnDestroy();
    expect(requests[1].closed).toBe(true);
  });

  it.each([ 'team', 'services' ])('requests no messages when the %s page closes before its members load', (mode) => {
    const { component, requestNews } = setup(mode);
    const members$ = new Subject<any[]>();
    component.getMembers = () => members$;
    component.initTeam('t1');

    component.ngOnDestroy();
    members$.next([]);

    expect(requestNews).not.toHaveBeenCalled();
  });

  it('requests messages when visits fail to load', () => {
    const { component, requestNews } = setup();
    component.couchService.findAll = () => throwError({ status: 500 });

    component.initTeam('t1');

    expect(requestNews).toHaveBeenCalledOnce();
  });

  it('stops loading and alerts when members fail to load', () => {
    const { component, requestNews } = setup();
    component.getMembers = () => throwError({ status: 500 });

    component.initTeam('t1');

    expect(component.newsLoading).toBe(false);
    expect(component.teamDataLoading).toBe(false);
    expect(component.planetMessageService.showAlert).toHaveBeenCalledOnce();
    expect(requestNews).not.toHaveBeenCalled();
  });

  it('requests messages on the services page', () => {
    const { component, requestNews } = setup('services');

    component.initTeam('local@parent');

    expect(requestNews).toHaveBeenCalledWith(expect.objectContaining({ viewId: 'local@parent' }));
  });
});

describe('TeamsViewComponent posting a message', () => {
  const setup = (notified$: any = throwError({ status: 500 })) => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const saved$ = new Subject<void>();
    const dialogRef = { close: vi.fn() };
    component.team = { _id: 't1', name: 'Team', teamType: 'local', teamPlanetCode: 'local' };
    component.newsService = { postNews: vi.fn(() => saved$) };
    component.sendNotifications = vi.fn(() => notified$);
    component.dialogsLoadingService = { stop: vi.fn() };
    component.planetMessageService = { showAlert: vi.fn() };
    return { component, saved$, dialogRef };
  };

  it('closes the dialog once the message is saved, even when notifying members fails', () => {
    const { component, saved$, dialogRef } = setup();

    component.postMessage({ message: 'Hello' }, undefined, dialogRef);
    expect(dialogRef.close).not.toHaveBeenCalled();

    saved$.next();
    saved$.complete();

    expect(component.sendNotifications).toHaveBeenCalledWith('message');
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    expect(component.dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(component.newsService.postNews).toHaveBeenCalledTimes(1);
    expect(component.planetMessageService.showAlert).not.toHaveBeenCalled();
  });

  it('frees the page while members are notified', () => {
    const notified$ = new Subject<void>();
    const { component, saved$, dialogRef } = setup(notified$);

    component.postMessage({ message: 'Hello' }, undefined, dialogRef);
    expect(component.dialogsLoadingService.stop).not.toHaveBeenCalled();
    saved$.next();
    saved$.complete();

    expect(component.dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(notified$.observed).toBe(true);
  });

  it('keeps the dialog open and alerts when the message is not saved', () => {
    const { component, saved$, dialogRef } = setup();

    component.postMessage({ message: 'Hello' }, undefined, dialogRef);
    saved$.error({ status: 500 });

    expect(component.planetMessageService.showAlert).toHaveBeenCalledTimes(1);
    expect(component.dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(component.sendNotifications).not.toHaveBeenCalled();
  });
});

describe('TeamsViewComponent task projections', () => {
  it('projects secondary assignments and separates same-id members by planet', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const local = { userId: 'alex', userPlanetCode: 'planet-a' };
    const remote = { userId: 'alex', userPlanetCode: 'planet-b' };
    const other = { userId: 'other', userPlanetCode: 'planet-a' };
    const localTask = { _id: 'local', assignees: [ other, local ], completed: false };
    const remoteTask = { _id: 'remote', assignees: [ remote ], completed: false };
    component.members = [ local, remote, other ];
    component.tasksService = { sortedTasks: tasks => tasks };
    component.planetCode = 'planet-a';
    component.userStatus = 'member';
    component.isUserLeader = false;
    component.user = { _id: 'alex', planetCode: 'planet-a' };

    component.setTasks([ localTask, remoteTask ]);

    expect(component.members[0].tasks).toEqual([ localTask ]);
    expect(component.members[1].tasks).toEqual([ remoteTask ]);
    expect(component.taskCount).toBe(1);
  });

  it('matches membership on the local planet code rather than the user doc planet', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    component.planetCode = 'planet-a';
    const user = { _id: 'alex', planetCode: 'planet-b' };

    expect(component.isUserInMemberDocs([ { userId: 'alex', userPlanetCode: 'planet-a' } ], user)).toBe(true);
    expect(component.isUserInMemberDocs([ { userId: 'alex' } ], user)).toBe(true);
    expect(component.isUserInMemberDocs([ { userId: 'alex', userPlanetCode: 'planet-b' } ], user)).toBe(false);
  });

  it('uses one spinner owner when adding a member from the dialog', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    const dialogRef = { close: vi.fn() };
    let dialogCfg: any;
    component.dialog = { open: vi.fn((_, cfg) => (dialogCfg = cfg, dialogRef)) };
    component.dialogsLoadingService = dialogsLoadingService;
    component.members = [];
    component.planetMessageService = { showMessage: vi.fn() };
    component.teamsService = { addMembers: () => of({ ok: true }), sendNotifications: () => of({}) };
    component.router = { url: '/teams/t1' };
    component.team = { _id: 't1' };
    component.requests = [];
    component.getMembers = () => of([]);

    component.openInviteMemberDialog();
    const selected = { _id: 'u1' };
    const addTable = new TablesAddDialogComponent(dialogRef as any, dialogCfg.data, dialogsLoadingService as any);
    addTable.usersComponent = {
      usersTable: { tableData: { data: [ selected ] }, selection: { selected: [ selected ] } }
    } as any;
    addTable.ok();

    expect(dialogCfg.data.noSpinner).toBe(true);
    expect(dialogsLoadingService.start).toHaveBeenCalledTimes(1);
    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('keeps the overlay up until the refresh after linking resources', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const dialogsLoadingService = { stop: vi.fn() };
    const dialogRef = { close: vi.fn() };
    const refresh = new Subject<any>();
    let dialogCfg: any;
    component.dialog = { open: vi.fn((_, cfg) => (dialogCfg = cfg, dialogRef)) };
    component.dialogsLoadingService = dialogsLoadingService;
    component.teamsService = { linkResourcesToTeam: () => of([]) };
    component.uploadService = { isPending: () => false };
    component.resources = [];
    component.getMembers = () => refresh;

    component.openResourcesDialog();
    dialogCfg.data.okClick([ { doc: { _id: 'r1' } } ]);

    expect(dialogRef.close).toHaveBeenCalled();
    expect(dialogsLoadingService.stop).not.toHaveBeenCalled();
    refresh.next([]);
    refresh.complete();
    expect(dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
  });

  const pickWhileUploading = (whenSaved: (id: string) => any) => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const dialogRef = { close: vi.fn() };
    const linkResourcesToTeam = vi.fn((resources: any[], team: any) => of([]));
    let dialogCfg: any;
    component.dialog = { open: vi.fn((_, cfg) => (dialogCfg = cfg, dialogRef)) };
    component.dialogsLoadingService = { stop: vi.fn() };
    component.teamsService = { linkResourcesToTeam };
    component.uploadService = { isPending: () => true, whenSaved };
    component.resources = [];
    component.team = { _id: 't1' };
    component.getMembers = () => of([]);
    component.openResourcesDialog();
    return { component, dialogRef, linkResourcesToTeam, okClick: dialogCfg.data.okClick };
  };

  it('closes the picker at once for a resource still uploading and links it once saved', () => {
    const saved = new Subject<boolean>();
    const { component, dialogRef, linkResourcesToTeam, okClick } = pickWhileUploading(() => saved);
    const picked = [ { doc: { _id: 'r1' } } ];
    okClick(picked);

    expect(dialogRef.close).toHaveBeenCalled();
    expect(component.dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
    expect(linkResourcesToTeam).not.toHaveBeenCalled();
    component.team = { _id: 't2' };
    saved.next(true);
    saved.complete();
    expect(linkResourcesToTeam).toHaveBeenCalledWith(picked, { _id: 't1' });
  });

  it('links the rest of a pick when one of its uploads is removed', () => {
    const removed = new Subject<boolean>();
    const { linkResourcesToTeam, okClick } = pickWhileUploading(id => id === 'r1' ? of(true) : removed);
    const existing = { doc: { _id: 'r1' } };
    okClick([ existing, { doc: { _id: 'r2' } } ]);

    removed.next(false);
    removed.complete();

    expect(linkResourcesToTeam).toHaveBeenCalledWith([ existing ], { _id: 't1' });
  });

  it('shows duplicate join requests as one card but deletes every copy when adding the member', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const request = { docType: 'request', userId: 'org.couchdb.user:alex', userPlanetCode: 'planet-a' };
    const requestDocs = [ { ...request, _id: 'r2', createdDate: 2 }, { ...request, _id: 'r1', createdDate: 1 } ];
    const addMembers = vi.fn(() => throwError(() => new Error('stop')));
    component.team = { _id: 't1' };
    component.teamsService = { getTeamMembers: () => of(requestDocs), getTeamResources: () => of([]), addMembers };
    component.setStatus = vi.fn();
    component.setTasks = vi.fn();
    component.userService = { get: () => ({}) };
    component.dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    component.dialogRef = { close: vi.fn() };
    component.refreshMembersOnError = (error) => throwError(() => error);
    component.planetMessageService = { showAlert: vi.fn() };

    component.getMembers().subscribe();
    expect(component.requests.map(doc => doc._id)).toEqual([ 'r1' ]);

    component.addMembers([ { _id: 'org.couchdb.user:alex', planetCode: 'planet-a' } ]);
    expect((addMembers.mock.calls[0] as any[])[2].map(doc => doc._id)).toEqual([ 'r1', 'r2' ]);
  });

  it('opens a linked tab once, even if already on it, so a later tab click stays put', () => {
    vi.useFakeTimers();
    const component: any = Object.create(TeamsViewComponent.prototype);
    component.applicantTab = { position: 2 };
    component.initTab = 'applicantTab';
    component.tabSelectedIndex = 0;

    component.ngAfterViewChecked();
    vi.runAllTimers();
    expect(component.tabSelectedIndex).toBe(2);

    component.tabSelectedIndex = 0;
    component.ngAfterViewChecked();
    vi.runAllTimers();
    expect(component.tabSelectedIndex).toBe(0);

    component.applicantTab = { position: 0 };
    component.initTab = 'applicantTab';
    component.ngAfterViewChecked();
    vi.runAllTimers();
    expect(component.initTab).toBe('');
    vi.useRealTimers();
  });

  it('notifies members only when a join request is written', () => {
    const component: any = Object.create(TeamsViewComponent.prototype);
    const sendNotifications = vi.fn(() => of({}));
    component.team = { _id: 't1' };
    component.user = { _id: 'alex' };
    component.members = [];
    component.getMembers = () => of([]);
    component.sendNotifications = sendNotifications;
    component.dialogsLoadingService = { stop: vi.fn() };

    component.teamsService = { requestToJoinTeam: () => of(false) };
    component.changeMembershipRequest('request')().subscribe();
    expect(sendNotifications).not.toHaveBeenCalled();

    component.teamsService = { requestToJoinTeam: () => of(true) };
    component.changeMembershipRequest('request')().subscribe();
    expect(sendNotifications).toHaveBeenCalledTimes(1);
  });

  it('disables adding members only when the team enables hasMemberLimit and reaches its limit', () => {
    const memberDocs = [
      { docType: 'membership', userId: 'org.couchdb.user:a' },
      { docType: 'membership', userId: 'org.couchdb.user:b' }
    ];
    const load = (team: any, docs = memberDocs) => {
      const component: any = Object.create(TeamsViewComponent.prototype);
      component.team = team;
      component.teamsService = { getTeamMembers: () => of(docs), getTeamResources: () => of([]) };
      component.setStatus = vi.fn();
      component.setTasks = vi.fn();
      component.userService = { get: () => ({}) };
      component.getMembers().subscribe();
      return component.disableAddingMembers;
    };

    expect(load({ _id: 't1', limit: 2 })).toBe(false);
    expect(load({ _id: 't1', limit: 2, hasMemberLimit: false })).toBe(false);
    expect(load({ _id: 't1', limit: 2, hasMemberLimit: true })).toBe(true);
    expect(load({ _id: 't1', limit: 2, hasMemberLimit: true }, memberDocs.slice(0, 1))).toBe(false);
    expect(load({ _id: 't1', limit: 0, hasMemberLimit: true })).toBe(false);
  });
});
