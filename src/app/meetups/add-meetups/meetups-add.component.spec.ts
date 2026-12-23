import { FormBuilder } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { MeetupsAddComponent } from './meetups-add.component';

describe('MeetupsAddComponent', () => {
  const creator = { _id: 'org.couchdb.user:ann', name: 'ann', isUserAdmin: false };
  const admin = { _id: 'org.couchdb.user:admin', name: 'admin', isUserAdmin: true };
  const unrelated = { _id: 'org.couchdb.user:bob', name: 'bob', isUserAdmin: false };

  const createComponent = (user: any, options: { path?: string, storedMeetup?: any, loadError?: boolean } = {}) => {
    let activeUser = user;
    const couchService = {
      datePlaceholder: {},
      get: vi.fn(() => options.loadError ? throwError(new Error('offline')) : of(options.storedMeetup)),
      updateDocument: vi.fn(() => of({}))
    };
    const notificationsService = { notifyMeetupChange: vi.fn(() => of(null)) };
    const planetMessageService = { showAlert: vi.fn(), showMessage: vi.fn() };
    const router = { navigate: vi.fn() };
    const dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    const meetupService = {
      canEditMeetup: vi.fn((meetup: any, context: any = {}) =>
        !!activeUser?._id && !context.readOnly && (
          activeUser.isUserAdmin ||
          activeUser.roles?.includes('leader') ||
          (context.leaderOfTeamId && context.leaderOfTeamId === meetup?.link?.teams) ||
          activeUser.name === meetup?.createdBy
        ))
    };
    const component = new MeetupsAddComponent(
      couchService as any,
      planetMessageService as any,
      router as any,
      { snapshot: { data: {}, url: [ { path: options.path || 'add' } ], paramMap: { get: () => 'm1' } } } as any,
      new FormBuilder().nonNullable,
      { get: vi.fn(() => activeUser) } as any,
      { configuration: { code: 'planet' } } as any,
      meetupService as any,
      notificationsService as any,
      dialogsLoadingService as any
    );
    const setMeetupData = vi.spyOn(component, 'setMeetupData');
    const goBack = vi.spyOn(component, 'goBack').mockImplementation(() => {});
    return {
      component,
      couchService,
      notificationsService,
      planetMessageService,
      router,
      meetupService,
      dialogsLoadingService,
      setMeetupData,
      goBack,
      setUser: (newUser: any) => activeUser = newUser
    };
  };

  it('leaves the dialog without loading a meetup the user cannot edit', () => {
    const { component, planetMessageService, setMeetupData, goBack } = createComponent(unrelated);
    component.isDialog = true;
    component.meetup = { _id: 'm1', createdBy: 'ann' };

    component.ngOnInit();

    expect(planetMessageService.showAlert).toHaveBeenCalled();
    expect(goBack).toHaveBeenCalled();
    expect(setMeetupData).not.toHaveBeenCalled();
  });

  it('loads the meetup in the dialog for its creator', () => {
    const { component, planetMessageService, setMeetupData, goBack } = createComponent(creator);
    component.isDialog = true;
    component.meetup = { _id: 'm1', createdBy: 'ann' };

    component.ngOnInit();

    expect(setMeetupData).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm1' }));
    expect(planetMessageService.showAlert).not.toHaveBeenCalled();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('loads a linked meetup for the leader of that team', () => {
    const { component, setMeetupData, goBack } = createComponent(unrelated);
    component.isDialog = true;
    component.leaderOfTeamId = 'team-1';
    component.meetup = { _id: 'm1', createdBy: 'ann', link: { teams: 'team-1' } };

    component.ngOnInit();

    expect(setMeetupData).toHaveBeenCalled();
    expect(goBack).not.toHaveBeenCalled();
  });

  it('redirects away from the update route after loading a meetup the user cannot edit', () => {
    const { component, planetMessageService, router, setMeetupData } = createComponent(unrelated, {
      path: 'update',
      storedMeetup: { _id: 'm1', createdBy: 'ann' }
    });

    component.ngOnInit();

    expect(planetMessageService.showAlert).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith([ '/meetups' ]);
    expect(setMeetupData).not.toHaveBeenCalled();
  });

  it('loads the meetup from the update route for an administrator', () => {
    const { component, planetMessageService, router, setMeetupData } = createComponent(admin, {
      path: 'update',
      storedMeetup: { _id: 'm1', createdBy: 'ann' }
    });

    component.ngOnInit();

    expect(setMeetupData).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm1' }));
    expect(planetMessageService.showAlert).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('leaves the update route when loading the meetup fails', () => {
    const { component, planetMessageService, router, setMeetupData } = createComponent(creator, {
      path: 'update',
      loadError: true
    });

    component.ngOnInit();

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('There was a problem loading this meetup');
    expect(router.navigate).toHaveBeenCalledWith([ '/meetups' ]);
    expect(setMeetupData).not.toHaveBeenCalled();
  });

  it('finishes the edit when announcing the change fails', () => {
    const { component, couchService, notificationsService, planetMessageService, goBack } = createComponent(creator);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    component.setMeetupData({ _id: 'm1', _rev: '1-a', createdBy: 'ann' });
    notificationsService.notifyMeetupChange = vi.fn(() => throwError(new Error('offline')));

    component.updateMeetup({ title: 'Changed meetup', startDate: null, endDate: null });

    expect(couchService.updateDocument).toHaveBeenCalled();
    expect(goBack).toHaveBeenCalled();
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('Edited event: Changed meetup');
    expect(consoleError).toHaveBeenCalledWith('Failed to notify meetup participants', expect.any(Error));
    consoleError.mockRestore();
  });

  it('keeps the stored owner and placement when the form and route would rewrite them', () => {
    const { component, couchService } = createComponent(admin);
    const stored = {
      _id: 'm1', _rev: '1-a', createdBy: 'ann', sourcePlanet: 'child',
      link: { teams: 'team-1' }, sync: { type: 'sync', planetCode: 'child' }
    };
    component.setMeetupData(stored);

    component.updateMeetup({
      title: 'Changed meetup', startDate: null, endDate: null,
      createdBy: 'admin', sourcePlanet: 'planet', link: {}, sync: undefined
    });

    expect(couchService.updateDocument).toHaveBeenCalledWith('meetups', expect.objectContaining({
      title: 'Changed meetup', createdBy: 'ann', sourcePlanet: 'child',
      link: { teams: 'team-1' }, sync: { type: 'sync', planetCode: 'child' }
    }));
  });

  it('releases the page and marks the edits unsaved again when the save fails', () => {
    const { component, couchService, planetMessageService, dialogsLoadingService, goBack } = createComponent(creator);
    component.setMeetupData({ _id: 'm1', _rev: '1-a', createdBy: 'ann' });
    component.hasUnsavedChanges = false;
    couchService.updateDocument = vi.fn(() => throwError(new Error('offline')));

    component.updateMeetup({ title: 'Changed meetup', startDate: null, endDate: null });

    expect(dialogsLoadingService.stop).toHaveBeenCalled();
    expect(planetMessageService.showAlert).toHaveBeenCalledWith('There was a problem saving your changes.');
    expect(component.hasUnsavedChanges).toBe(true);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('rechecks authorization against the loaded meetup before persisting', () => {
    const { component, couchService, planetMessageService, setUser } = createComponent(creator);
    component.setMeetupData({ _id: 'm1', _rev: '1-a', createdBy: 'ann' });
    setUser(unrelated);

    component.updateMeetup({ title: 'Changed meetup', startDate: null, endDate: null });

    expect(couchService.updateDocument).not.toHaveBeenCalled();
    expect(planetMessageService.showAlert).toHaveBeenCalledWith('You are not authorized to edit this meetup');
  });

  describe('weekdays', () => {
    it('lets the edit dialog save a change to the weekdays alone', () => {
      const { component } = createComponent(creator);
      component.isDialog = true;
      component.meetup = { _id: 'm1', createdBy: 'ann', recurring: 'weekly', day: [ 'Monday' ] };
      component.ngOnInit();
      expect(component.meetupForm.dirty).toBe(false);

      component.onDayChange('Wednesday', true);

      expect(component.meetupForm.dirty).toBe(true);
    });
  });

  const openNewEvent = (startDate: Date, endDate: Date) => {
    const { component } = createComponent(creator);
    component.isDialog = true;
    component.meetup = { startDate, endDate };
    component.ngOnInit();
    return component.meetupForm.controls;
  };

  it('keeps an untouched end date at the later of its opening value and the start', () => {
    const { startDate, endDate } = openNewEvent(new Date(2026, 11, 3), new Date(2026, 11, 6));

    startDate.setValue(new Date(2026, 11, 10));
    expect(endDate.value).toEqual(new Date(2026, 11, 10));
    startDate.setValue(new Date(2026, 11, 12));
    expect(endDate.value).toEqual(new Date(2026, 11, 12));
    startDate.setValue(new Date(2026, 11, 4));
    expect(endDate.value).toEqual(new Date(2026, 11, 6));
  });

  it('moves a one-day event\'s untouched end date with its start, earlier too', () => {
    const { startDate, endDate } = openNewEvent(new Date(2026, 11, 10), new Date(2026, 11, 10, 23, 59, 59, 999));

    startDate.setValue(new Date(2026, 11, 3));

    expect(endDate.value).toEqual(new Date(2026, 11, 3));
  });

  it('leaves an end date the member changed', () => {
    const { startDate, endDate } = openNewEvent(new Date(2026, 11, 3), new Date(2026, 11, 3));
    endDate.setValue(new Date(2026, 11, 4));
    endDate.markAsDirty();

    startDate.setValue(new Date(2026, 11, 5));

    expect(endDate.value).toEqual(new Date(2026, 11, 4));
  });

  it('asks for no end time on a single day picked in the calendar', () => {
    const { startTime, endTime } = openNewEvent(new Date(2026, 11, 3), new Date(2026, 11, 3, 23, 59, 59, 999));

    startTime.setValue('10:00');

    expect(endTime.hasError('required')).toBe(false);
  });
});
