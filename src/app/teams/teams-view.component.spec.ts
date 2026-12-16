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
});
