import { signal } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { convertToParamMap } from '@angular/router';
import { BehaviorSubject, EMPTY, Subject, Subscription, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { DeviceType } from '@shared/ui/device-info.service';

import { CommunityComponent } from './community.component';
import { NewsLabelsDialogComponent } from '../news/news-labels-dialog.component';
import { LoginDialogComponent, loginDialogConfig } from '../login/login-dialog.component';

describe('CommunityComponent custom labels', () => {
  it('allows community leaders and planet managers to manage community labels', () => {
    const component = Object.create(CommunityComponent.prototype) as CommunityComponent;
    component.planetCode = null;
    component.isCommunityLeader = true;
    (component as any).userService = { doesUserHaveRole: () => false };

    expect(component.canManageLabels).toBe(true);

    component.isCommunityLeader = false;
    (component as any).userService = { doesUserHaveRole: () => true };

    expect(component.canManageLabels).toBe(true);
  });

  it('passes the services doc labels to the dialog and applies the saved vocabulary locally', () => {
    const component = Object.create(CommunityComponent.prototype) as CommunityComponent;
    const team = { _id: 'local@parent', customVoiceLabels: [ 'Announcement', 'Event' ] };
    component.planetCode = null;
    component.team = team;
    const open = vi.fn().mockReturnValue({ afterClosed: () => of([ 'Event' ]) });
    (component as any).dialog = {
      open
    };

    component.openManageLabelsDialog();

    expect(open).toHaveBeenCalledWith(NewsLabelsDialogComponent, {
      width: '500px',
      autoFocus: false,
      data: { target: 'community', team, customLabels: [ 'Announcement', 'Event' ] }
    });
    expect(component.customVoiceLabels).toEqual([ 'Event' ]);
  });
});

describe('CommunityComponent description', () => {
  const storedDoc = { _id: 'local@parent', _rev: '2-current', parentCode: 'parent', type: 'services', customVoiceLabels: [ 'Event' ] };

  const submitDescription = (stored$: any) => {
    const component = Object.create(CommunityComponent.prototype) as CommunityComponent;
    const teamsService = {
      ensureServicesDoc: vi.fn(() => stored$),
      updateTeam: vi.fn((team: any) => of({ ...team, _rev: '3-saved' }))
    };
    const planetMessageService = { showMessage: vi.fn(), showAlert: vi.fn() };
    const dialogRef = { close: vi.fn() };
    let submit: any;
    Object.assign(component, {
      planetCode: null,
      team: { _id: 'local@parent', _rev: '1-stale', type: 'services' },
      fb: new FormBuilder().nonNullable,
      teamsService,
      planetMessageService,
      dialogsFormService: { openDialogsForm: vi.fn((_title, _fields, _form, options) => submit = options.onSubmit) },
      dialogsLoadingService: { stop: vi.fn() }
    });

    component.openDescriptionDialog();
    submit({ description: ' About us ' }, undefined, dialogRef);
    return { component, teamsService, planetMessageService, dialogRef };
  };

  it('saves the description onto the stored services doc, not the copy loaded with the page', () => {
    const { component, teamsService, dialogRef } = submitDescription(of(storedDoc));

    expect(teamsService.updateTeam).toHaveBeenCalledWith({ ...storedDoc, description: 'About us' });
    expect(component.team).toEqual({ ...storedDoc, description: 'About us', _rev: '3-saved' });
    expect(dialogRef.close).toHaveBeenCalled();
  });

  it('refuses to overwrite a description saved since the dialog opened', () => {
    const changedDoc = { ...storedDoc, description: 'Written by another leader' };
    const { component, teamsService, planetMessageService, dialogRef } = submitDescription(of(changedDoc));

    expect(teamsService.updateTeam).not.toHaveBeenCalled();
    expect(planetMessageService.showAlert).toHaveBeenCalled();
    expect(component.team).toEqual(changedDoc);
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('keeps the dialog open and alerts when the save fails', () => {
    const { planetMessageService, dialogRef } = submitDescription(throwError({ status: 500 }));

    expect(planetMessageService.showAlert).toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });
});

describe('CommunityComponent posting a voice', () => {
  const setup = (notified$: any = throwError({ status: 500 })) => {
    const component = Object.create(CommunityComponent.prototype) as CommunityComponent;
    const saved$ = new Subject<void>();
    const postNews = vi.fn(() => saved$);
    const updateDocument = vi.fn(() => notified$);
    const record = vi.fn(() => of(true));
    const stop = vi.fn();
    const showAlert = vi.fn();
    const dialogRef = { close: vi.fn() };
    Object.assign(component, {
      planetCode: null,
      configuration: { code: 'local' },
      user: { _id: 'org.couchdb.user:ana' },
      onDestroy$: new Subject<void>(),
      newsService: { postNews },
      usersService: { getAllUsers: () => of([ { _id: 'org.couchdb.user:ben' } ]) },
      couchService: { findAll: () => of([]), updateDocument },
      challengesProgressService: { record },
      dialogsLoadingService: { stop },
      planetMessageService: { showAlert }
    });
    return { component, saved$, postNews, updateDocument, record, stop, showAlert, dialogRef };
  };

  it('closes the dialog once the voice is saved, even when notifying members fails', () => {
    const { component, saved$, postNews, updateDocument, record, stop, showAlert, dialogRef } = setup();

    component.postMessage({ message: 'Voice' }, undefined, dialogRef);
    expect(dialogRef.close).not.toHaveBeenCalled();

    saved$.next();
    saved$.complete();

    expect(updateDocument).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('voice_post');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(postNews).toHaveBeenCalledTimes(1);
    expect(showAlert).not.toHaveBeenCalled();
  });

  it('frees the page while members are notified, and leaving does not cancel it', () => {
    const notified$ = new Subject<void>();
    const { component, saved$, stop, dialogRef } = setup(notified$);

    component.postMessage({ message: 'Voice' }, undefined, dialogRef);
    expect(stop).not.toHaveBeenCalled();
    saved$.next();
    saved$.complete();
    expect(stop).toHaveBeenCalledTimes(1);

    (component as any).onDestroy$.next();
    expect(notified$.observed).toBe(true);
  });

  it('keeps the dialog open and alerts when the voice is not saved', () => {
    const { component, saved$, updateDocument, record, stop, showAlert, dialogRef } = setup();

    component.postMessage({ message: 'Voice' }, undefined, dialogRef);
    saved$.error({ status: 500 });

    expect(showAlert).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(updateDocument).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });
});

describe('CommunityComponent remote exchange behavior', () => {
  const createComponent = (
    localPlanetType: 'center' | 'nation' = 'nation',
    code: string | null = 'remote',
    user: any = { _id: 'user', isUserAdmin: false, roles: [] }
  ) => {
    const configuration = {
      _id: 'configuration',
      code: 'local',
      parentCode: 'parent',
      planetType: localPlanetType
    };
    const router = { navigate: vi.fn() };
    const params = convertToParamMap(code ? { code } : {});
    const routeParamMap = new BehaviorSubject(params);
    const route = {
      snapshot: { paramMap: params },
      paramMap: routeParamMap
    };
    const stateService = {
      configuration,
      couchStateListener: vi.fn(() => EMPTY),
      requestData: vi.fn()
    };
    const dialog = { open: vi.fn() };
    const dialogsFormService = { openDialogsForm: vi.fn() };
    const newsService = { newsUpdated$: EMPTY as any, requestNews: vi.fn(() => new Subscription()) };
    const teamsService = { getTeamMembers: vi.fn(() => of([])) };
    const couchService = {
      findAll: vi.fn((_db: unknown, _query: unknown) => of([])),
      get: vi.fn(() => of({ _id: 'remote@local', description: '' })),
      updateDocument: vi.fn((_db: string, _doc: unknown) => of({})),
      bulkDocs: vi.fn()
    };
    const dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    const planetMessageService = { showAlert: vi.fn() };
    const userChange$ = new Subject<any>();
    const currentUser: any = { value: user };
    const userService = { get: vi.fn(() => currentUser.value), userChange$ };
    const usersService = { usersListener: vi.fn(() => EMPTY), requestUsers: vi.fn() };
    const deviceInfoService = { deviceType: signal(DeviceType.DESKTOP) };
    const challengesService: any = { getActiveChallenge: vi.fn(() => of(undefined)), announceOnce: vi.fn(() => EMPTY) };
    const component = new CommunityComponent(
      dialog as any,
      router as any,
      route as any,
      stateService as any,
      newsService as any,
      dialogsFormService as any,
      dialogsLoadingService as any,
      teamsService as any,
      couchService as any,
      planetMessageService as any,
      userService as any,
      usersService as any,
      {} as any,
      deviceInfoService as any,
      {} as any,
      { checkConfiguration: vi.fn(() => of(undefined)) } as any,
      challengesService
    );
    component.tabGroup = { selectedIndex: 0 } as any;

    return {
      component, couchService, dialog, dialogsFormService, newsService, routeParamMap, router, stateService, teamsService, userChange$,
      currentUser, challengesService, planetMessageService
    };
  };

  it.each([
    [ 'unfinished', true, 1 ],
    [ 'finished, or its progress didn\'t load', false, 0 ]
  ])('reminds a learner once the announcement closes with the challenge %s', (_, needsReminder, reminders) => {
    const { component, couchService, challengesService } = createComponent('nation', null);
    const closed = new Subject<void>();
    const announcement = { needsReminder: () => needsReminder, challenge: { _id: 'reto' } };
    challengesService.announceOnce = vi.fn(() => of({ afterClosed: () => closed, componentInstance: announcement }));
    challengesService.createChallengeNotification = vi.fn((userId, challenge) => ({ _id: `challenge:${challenge._id}:${userId}` }));

    component.communityChallenge();
    expect(couchService.updateDocument).not.toHaveBeenCalled();
    closed.next();

    expect(couchService.updateDocument).toHaveBeenCalledTimes(reminders);
    if (reminders) {
      expect(couchService.updateDocument).toHaveBeenCalledWith('notifications', { _id: 'challenge:reto:user' });
    }
  });

  it('treats a missing team doc as a community without one', () => {
    const { component, couchService } = createComponent();
    couchService.get = vi.fn(() => throwError({ status: 404, statusText: '' }));

    component.ngOnInit();

    expect(component.servicesDescriptionLabel).toBe('Add');
    expect(component.teamLoading).toBe(false);
    expect(component.teamLoaded).toBe(true);
  });

  it('keeps label editing off when the team doc fails to load', () => {
    const { component, couchService } = createComponent();
    couchService.get = vi.fn(() => throwError({ status: 500, statusText: '' }));

    component.ngOnInit();

    expect(component.teamLoading).toBe(false);
    expect(component.teamLoaded).toBe(false);
  });

  it('stops loading when voices fail, and keeps the ones on screen when a refresh fails', () => {
    const { component, newsService } = createComponent();
    const newsUpdated$ = new Subject<any>();
    newsService.newsUpdated$ = newsUpdated$;
    component.ngOnInit();

    newsUpdated$.next(null);
    expect(component.newsLoading).toBe(false);
    expect(component.news).toEqual([]);

    const voice = { _id: 'voice-1', doc: { time: 1 } };
    newsUpdated$.next([ voice ]);
    newsUpdated$.next(null);
    expect(component.news).toEqual([ voice ]);
  });

  it('loads member data, not voices, when a guest logs in', () => {
    const { component, couchService, newsService, teamsService, userChange$, currentUser } = createComponent('nation', null, { name: '' });
    component.ngOnInit();
    expect(teamsService.getTeamMembers).not.toHaveBeenCalled();
    expect(component.teamLoaded).toBe(false);

    currentUser.value = { _id: 'user-2', isUserAdmin: false, roles: [ 'learner' ] };
    userChange$.next(currentUser.value);

    expect(newsService.requestNews).toHaveBeenCalledTimes(1);
    expect(teamsService.getTeamMembers).toHaveBeenCalledTimes(1);
    expect(couchService.get).toHaveBeenCalledWith('teams/local@parent');
    expect(component.teamLoaded).toBe(true);
  });

  it('restarts a remote load when a login lands before its configuration', () => {
    const { component, couchService, newsService, teamsService, userChange$, currentUser } = createComponent();
    const configuration$ = new Subject<any[]>();
    couchService.findAll = vi.fn(() => configuration$);
    component.ngOnInit();

    userChange$.next(currentUser.value);
    configuration$.next([ { code: 'remote', name: 'Remote' } ]);

    expect(newsService.requestNews).toHaveBeenCalledTimes(1);
    expect(component.teamId).toBe('remote@local');
    expect(teamsService.getTeamMembers).toHaveBeenCalledWith(expect.objectContaining({ _id: 'remote@local' }), true);
    expect(component.teamLoaded).toBe(true);
  });

  it('drops member data still loading when the user logs out', () => {
    const { component, couchService, teamsService, userChange$, currentUser } = createComponent('nation', null, { name: '' });
    const servicesDoc$ = new Subject<any>();
    teamsService.getTeamMembers.mockReturnValue(of([ { docType: 'link', title: 'Clinic' } ]));
    couchService.get = vi.fn(() => servicesDoc$);
    component.ngOnInit();
    currentUser.value = { _id: 'user-2', isUserAdmin: false, roles: [ 'learner' ] };
    userChange$.next(currentUser.value);

    currentUser.value = { name: '' };
    userChange$.next(currentUser.value);
    servicesDoc$.next({ _id: 'local@parent', _rev: '1-a' });

    expect(component.links).toEqual([]);
    expect(component.teamLoaded).toBe(false);
    expect(component.teamLoading).toBe(false);
  });

  it('clears member data on logout and reloads only that on the next login', () => {
    const { component, newsService, teamsService, userChange$, currentUser } = createComponent('nation', null);
    teamsService.getTeamMembers.mockReturnValue(of([ { docType: 'link', title: 'Clinic' } ]));
    component.ngOnInit();
    expect(component.links.length).toBe(1);
    component.tabGroup.selectedIndex = 4;

    currentUser.value = { name: '' };
    userChange$.next(currentUser.value);
    expect(component.links).toEqual([]);
    expect(component.tabGroup.selectedIndex).toBe(0);
    expect(component.teamLoaded).toBe(false);

    currentUser.value = { _id: 'user-2', isUserAdmin: false, roles: [ 'learner' ] };
    userChange$.next(currentUser.value);
    userChange$.next(currentUser.value);

    expect(component.links.length).toBe(1);
    expect(teamsService.getTeamMembers).toHaveBeenCalledTimes(2);
    expect(newsService.requestNews).toHaveBeenCalledTimes(1);
  });

  it('sets remote exchange mode synchronously from the route snapshot', () => {
    const { component } = createComponent();

    expect(component.planetCode).toBe('remote');
    expect(component.isRemoteExchange).toBe(true);
  });

  it('derives missing child configuration metadata from the local planet', () => {
    const { component } = createComponent('center');

    component.ngOnInit();

    expect(component.configuration).toEqual({
      code: 'remote',
      name: 'remote',
      planetType: 'nation'
    });
    component.ngOnDestroy();
  });

  it('keeps the remote route stable and resets reply state when returning to voices', () => {
    const { component, router } = createComponent();
    component.activeReplyId = 'voice-id';

    component.tabChanged({ index: 1, tab: {} as any });
    expect(component.activeReplyId).toBe('voice-id');
    component.tabChanged({ index: 0, tab: {} as any });

    expect(router.navigate).not.toHaveBeenCalled();
    expect(component.activeReplyId).toBeNull();
    expect(component.lastReplyId).toBeNull();
  });

  it.each([
    [ 'returns to Our Voices when the guest closes it', undefined, 0 ],
    [ 'stays on the tab when the guest logs in', 'loggedIn', 3 ]
  ])('opens the login dialog for a locked tab and %s', (_, loginState, selectedIndex) => {
    const { component, dialog } = createComponent('nation', null, { name: '' });
    const closed = new Subject<string>();
    dialog.open.mockReturnValue({ afterClosed: () => closed });
    component.tabGroup.selectedIndex = 3;

    component.tabChanged({ index: 3, tab: {} as any });
    expect(dialog.open).toHaveBeenCalledWith(LoginDialogComponent, loginDialogConfig);
    closed.next(loginState);

    expect(component.tabGroup.selectedIndex).toBe(selectedIndex);
  });

  it('keeps a guest on their tab when AuthGuard unsets them again', () => {
    const { component, userChange$, currentUser } = createComponent('nation', null, { name: '' });
    component.ngOnInit();
    component.tabGroup.selectedIndex = 5;

    userChange$.next(currentUser.value);

    expect(component.tabGroup.selectedIndex).toBe(5);
  });

  it('leaves the calendar tab open to guests', () => {
    const { component, dialog } = createComponent('nation', null, { name: '' });
    component.calendarTab = {} as any;

    component.tabChanged({ index: 5, tab: component.calendarTab });

    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('blocks local mutation handlers when invoked directly on a remote exchange', () => {
    const { component, couchService, dialog, dialogsFormService } = createComponent();

    component.openAddMessageDialog();
    component.postMessage({ message: 'Voice' }, undefined, undefined);
    component.openLinkDialog();
    component.openLinkDialog({});
    component.openDeleteLinkDialog({});
    component.moveLink([ { _id: 'l1' }, { _id: 'l2' } ], 0, 1);
    component.confirmDeleteDescription();
    component.openChangeTitleDialog({ member: {} });
    component.openDescriptionDialog();

    expect(dialog.open).not.toHaveBeenCalled();
    expect(dialogsFormService.openDialogsForm).not.toHaveBeenCalled();
    expect(couchService.bulkDocs).not.toHaveBeenCalled();
  });

  it('saves only the moved links and keeps their new revs without reloading', () => {
    const { component, couchService, teamsService } = createComponent('nation', null);
    const [ a, b, c ] = [ { _id: 'a', _rev: '1', order: 0 }, { _id: 'b', _rev: '1', order: 1 }, { _id: 'c', _rev: '1', order: 2 } ];
    component.links = [ a, b, c ];
    couchService.bulkDocs.mockReturnValue(of({ res: [ { ok: true, id: 'b', rev: '2' }, { ok: true, id: 'a', rev: '2' } ] }));

    component.moveLink(component.links, 1, -1);

    expect(couchService.bulkDocs).toHaveBeenCalledWith('teams', [ { ...b, order: 0 }, { ...a, order: 1 } ]);
    expect(component.links).toEqual([ { ...b, order: 0, _rev: '2' }, { ...a, order: 1, _rev: '2' }, c ]);
    expect(teamsService.getTeamMembers).not.toHaveBeenCalled();
  });

  it('alerts and reloads the links when CouchDB rejects part of a reorder', () => {
    const { component, couchService, planetMessageService, teamsService } = createComponent('nation', null);
    component.links = [ { _id: 'a', order: 0 }, { _id: 'b', order: 1 } ];
    couchService.bulkDocs.mockReturnValue(of({ res: [ { ok: true, id: 'b', rev: '2' }, { id: 'a', error: 'conflict' } ] }));

    component.moveLink(component.links, 0, 1);

    expect(planetMessageService.showAlert).toHaveBeenCalled();
    expect(teamsService.getTeamMembers).toHaveBeenCalled();
  });

  it('cancels the previous exchange load when the route code changes', () => {
    const { component, couchService, routeParamMap } = createComponent();
    const firstRequest = new BehaviorSubject<any[]>([]);
    const secondRequest = new BehaviorSubject<any[]>([]);
    couchService.findAll.mockImplementation((_db, query: any) =>
      query.selector.code === 'remote' ? firstRequest : secondRequest
    );

    component.ngOnInit();
    expect(firstRequest.observers.length).toBe(1);

    routeParamMap.next(convertToParamMap({ code: 'second' }));

    expect(firstRequest.observers.length).toBe(0);
    expect(secondRequest.observers.length).toBe(1);
    component.ngOnDestroy();
  });
});
