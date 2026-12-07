import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogsListService } from '@shared/dialogs/dialogs-list.service';
import { DialogGuardService } from '@shared/dialogs/dialog-guard.service';
import { StateService } from '@shared/state.service';
import { DeviceInfoService } from '@shared/ui/device-info.service';
import { MeetupService } from '../meetups.service';
import { UsersProfileDialogService } from '../../users/users-profile/users-profile-dialog.service';
import { MeetupsViewComponent } from './meetups-view.component';

describe('MeetupsViewComponent authorization', () => {
  const createComponent = (meetupDetail: any = {}, options: { parent?: boolean, editable?: boolean } = {}) => {
    const meetupService = {
      canEditMeetup: vi.fn((meetup: any, context: any) => !context.readOnly && meetup?.createdBy === 'ann'),
      openDeleteDialog: vi.fn()
    };
    const component = new MeetupsViewComponent(
      {} as any,
      {} as any,
      undefined as any,
      undefined as any,
      { currentTime: vi.fn(() => of(0)) } as any,
      {} as any,
      { snapshot: { data: { parent: options.parent || false }, paramMap: { get: () => 'm1' } } } as any,
      meetupService as any,
      {} as any,
      { get: vi.fn(() => ({ name: 'ann' })) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { isMobile: () => false } as any
    );
    component.meetupDetail = meetupDetail;
    component.editable = options.editable ?? true;
    return { component, meetupService };
  };

  it('delegates its manage decision to MeetupService', () => {
    const meetup = { createdBy: 'ann' };
    const { component, meetupService } = createComponent(meetup);

    expect(component.canManage).toBe(true);
    expect(meetupService.canEditMeetup).toHaveBeenCalledWith(meetup, {
      leaderOfTeamId: undefined,
      readOnly: false
    });
  });

  it('answers per meetup rather than once for the session', () => {
    const { component } = createComponent({ createdBy: 'bob' });

    expect(component.canManage).toBe(false);

    component.meetupDetail = { createdBy: 'ann' };

    expect(component.canManage).toBe(true);
  });

  it('does not expose management actions for parent meetups', () => {
    const { component } = createComponent({ createdBy: 'ann' }, { parent: true });

    expect(component.canManage).toBe(false);
  });

  it('opens the update page when Edit is used outside the dialog', () => {
    const { component } = createComponent({ _id: 'm1', createdBy: 'ann' });
    const router = { navigate: vi.fn() };
    Object.assign(component, { router });

    component.routeToEdit();

    expect(router.navigate).toHaveBeenCalledWith([ '/meetups/update', 'm1' ]);
  });

  it('ignores Join until the meetup has loaded', () => {
    const { component } = createComponent();
    const dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    Object.assign(component, { meetupDetail: undefined, dialogsLoadingService });

    expect(() => component.joinMeetup()).not.toThrow();
    expect(dialogsLoadingService.start).not.toHaveBeenCalled();
  });

  it('passes its read-only context to the guarded delete workflow', () => {
    const meetup = { createdBy: 'ann' };
    const { component, meetupService } = createComponent(meetup, { parent: true });

    component.deleteMeetup();

    expect(meetupService.openDeleteDialog).toHaveBeenCalledWith(meetup, expect.any(Function), {
      leaderOfTeamId: undefined,
      readOnly: true
    });
  });
});

describe('MeetupsViewComponent actions on phones', () => {
  const render = async (meetupDetail: any, isDialog = false) => {
    TestBed.configureTestingModule({
      imports: [ MeetupsViewComponent, MatIconTestingModule ],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { data: {}, paramMap: { get: () => 'm1' } } } },
        { provide: CouchService, useValue: { currentTime: () => of(0), post: () => of({ docs: [] }) } },
        { provide: MeetupService, useValue: { meetupUpdated$: new Subject(), canEditMeetup: (meetup: any) => meetup.createdBy === 'ann' } },
        { provide: UserService, useValue: { get: () => ({ name: 'ann' }) } },
        { provide: DeviceInfoService, useValue: { isMobile: signal(true), isTabletOrSmaller: signal(true) } },
        { provide: UsersProfileDialogService, useValue: {} },
        { provide: PlanetMessageService, useValue: {} },
        { provide: DialogsListService, useValue: {} },
        { provide: StateService, useValue: {} },
        { provide: DialogGuardService, useValue: {} },
        { provide: DialogsLoadingService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(MeetupsViewComponent);
    Object.assign(fixture.componentInstance, { meetupDetail, isDialog });
    fixture.detectChanges();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarnessOrNull(MatMenuHarness);
    if (!menu) {
      return { hasMenu: false, labels: [] };
    }
    await menu.open();
    const labels = await Promise.all((await menu.getItems()).map(async item => (await item.host()).text({ exclude: 'mat-icon' })));
    return { hasMenu: true, labels };
  };

  it('puts every band action in the menu for the meetup creator', async () => {
    expect(await render({ _id: 'm1', createdBy: 'ann' })).toEqual({ hasMenu: true, labels: [ 'Edit', 'Delete', 'Invite Member', 'Join' ] });
  });

  it('leaves editing out of the menu for other members', async () => {
    expect(await render({ _id: 'm1', createdBy: 'bob' })).toEqual({ hasMenu: true, labels: [ 'Invite Member', 'Join' ] });
  });

  it('shows no menu when a member has no actions in the dialog', async () => {
    expect(await render({ _id: 'm1', createdBy: 'bob' }, true)).toEqual({ hasMenu: false, labels: [] });
  });
});
