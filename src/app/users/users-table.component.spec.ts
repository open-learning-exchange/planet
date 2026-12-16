import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { By } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';

import { TableState, UsersTableComponent } from './users-table.component';
import { UsersService } from './users.service';

describe('UsersTableComponent', () => {
  let component: UsersTableComponent;
  let fixture: ComponentFixture<UsersTableComponent>;
  let dialog: MatDialog;
  let userService: UserService;
  let usersService: UsersService;
  let planetMessageService: PlanetMessageService;
  const mockUser = { _id: 'org.couchdb.user:johndoe', name: 'johndoe', planetCode: 'planet', roles: [ 'learner' ] };

  const openDeactivateDialog = () => {
    const event = { stopPropagation: vi.fn() } as unknown as Event;
    let dialogData: any;
    const dialogOpenSpy = vi.spyOn(dialog, 'open').mockImplementation((_, config) => {
      dialogData = config?.data;
      return { close: vi.fn() } as any;
    });

    component.deactivateClick(mockUser, event);

    return { dialogData, event, dialogOpenSpy };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        BrowserAnimationsModule,
        UsersTableComponent
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });

    dialog = TestBed.inject(MatDialog);
    userService = TestBed.inject(UserService);
    usersService = TestBed.inject(UsersService);
    planetMessageService = TestBed.inject(PlanetMessageService);

    vi.spyOn(userService, 'get').mockReturnValue({ isUserAdmin: true, name: 'admin' } as any);
    vi.spyOn(usersService, 'requestUsers').mockImplementation(() => {});
    vi.spyOn(planetMessageService, 'showMessage').mockImplementation(() => {});
    vi.spyOn(planetMessageService, 'showAlert').mockImplementation(() => {});

    fixture = TestBed.createComponent(UsersTableComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should create UsersTableComponent', () => {
    expect(component).toBeTruthy();
  });

  it('preserves selected users when the paginator changes page', async () => {
    const users = Array.from({ length: 51 }, (unused, index) => ({
      doc: { ...mockUser, _id: `user-${index}`, name: `user-${index}` }
    }));
    component.tableState = new TableState();
    fixture.componentRef.setInput('users', users);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.pageSelection.renderedRows).toEqual(users.slice(0, 50));
    component.pageSelection.masterToggle();
    component.paginator.nextPage();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.paginator.pageIndex).toBe(1);
    expect(component.pageSelection.renderedRows).toEqual(users.slice(50));
    expect(component.selection.selected).toEqual(users.slice(0, 50).map(row => row.doc));
  });

  it('should open DialogsPromptComponent with deactivate configuration when deactivateClick is called', () => {
    const { event, dialogOpenSpy } = openDeactivateDialog();

    expect(event.stopPropagation).toHaveBeenCalled();
    expect(dialogOpenSpy).toHaveBeenCalledWith(DialogsPromptComponent, {
      data: expect.objectContaining({
        amount: 'single',
        changeType: 'deactivate',
        type: 'user',
        displayName: 'johndoe'
      })
    });
  });

  it('should mark the deactivation consequence as a supplementary message', () => {
    const { dialogData } = openDeactivateDialog();

    expect(dialogData.extraMessage).toBe('Deactivating will remove all active roles for this user.');
    expect(dialogData.extraMessageType).toBe('supplementary');
  });

  it('should not call setRoles while the deactivation is unconfirmed', () => {
    const setRolesSpy = vi.spyOn(usersService, 'setRoles').mockReturnValue(of({ ok: true } as any));

    openDeactivateDialog();

    expect(setRolesSpy).not.toHaveBeenCalled();
  });

  it('should call setRoles with empty array when deactivation is confirmed', () => {
    const setRolesSpy = vi.spyOn(usersService, 'setRoles').mockReturnValue(of({ ok: true } as any));
    const { dialogData } = openDeactivateDialog();

    dialogData.okClick.request.subscribe(dialogData.okClick.onNext);

    expect(setRolesSpy).toHaveBeenCalledWith(mockUser, []);
    expect(usersService.requestUsers).toHaveBeenCalledWith(true);
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('User deactivated: johndoe');
  });

  it('should alert without refreshing users when the deactivation request fails', () => {
    vi.spyOn(usersService, 'setRoles').mockImplementation(() => {
      throw new Error('offline');
    });
    const { dialogData } = openDeactivateDialog();

    dialogData.okClick.request.subscribe({ error: dialogData.okClick.onError });

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('There was an error deactivating user.');
    expect(usersService.requestUsers).not.toHaveBeenCalled();
    expect(planetMessageService.showMessage).not.toHaveBeenCalled();
  });

  it('promotes only after the admin confirms', () => {
    const promoteSpy = vi.spyOn(usersService, 'promoteToAdmin').mockReturnValue(of([]) as any);
    let dialogData: any;
    vi.spyOn(dialog, 'open').mockImplementation((_, config) => {
      dialogData = config?.data;
      return { close: vi.fn() } as any;
    });

    component.toggleStatus({ stopPropagation: vi.fn() }, mockUser, 'admin', false);

    expect(dialogData.changeType).toBe('promote');
    expect(promoteSpy).not.toHaveBeenCalled();

    dialogData.okClick.request.subscribe(dialogData.okClick.onNext);

    expect(promoteSpy).toHaveBeenCalledWith(mockUser);
    expect(planetMessageService.showMessage).toHaveBeenCalledWith('johndoe promoted to admin');
  });

  it('closes the confirm and refreshes after a failed promotion', () => {
    vi.spyOn(usersService, 'promoteToAdmin').mockReturnValue(throwError(() => ({ status: 409 })));
    const close = vi.fn();
    let dialogData: any;
    vi.spyOn(dialog, 'open').mockImplementation((_, config) => {
      dialogData = config?.data;
      return { close } as any;
    });

    component.toggleStatus({ stopPropagation: vi.fn() }, mockUser, 'admin', false);
    dialogData.okClick.request.subscribe({ error: dialogData.okClick.onError });

    expect(close).toHaveBeenCalled();
    expect(usersService.requestUsers).toHaveBeenCalledWith(true);
    expect(planetMessageService.showAlert).toHaveBeenCalledWith('There was an error promoting user');
  });

  it('puts a removed role back when Undo is clicked', () => {
    const user = { ...mockUser, roles: [ 'learner', 'manager' ] };
    vi.spyOn(usersService, 'setRolesForUsers').mockReturnValue(of(undefined));
    vi.spyOn(planetMessageService, 'showUndo').mockReturnValue(of(undefined));
    const restoreSpy = vi.spyOn(usersService, 'restoreRoles').mockReturnValue(of(undefined));

    component.removeRole(user, 1);

    expect(usersService.setRolesForUsers).toHaveBeenCalledWith([ user ], [ 'learner' ]);
    expect(restoreSpy).toHaveBeenCalledWith(user);
  });

  it('shows admins the Promote button for active non-admin users', async () => {
    component.tableState = new TableState();
    fixture.componentRef.setInput('users', [
      { doc: { ...mockUser, isUserAdmin: false, roles: [ 'learner' ] } }
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    const promoteButton = fixture.debugElement.query(By.css('.km-promote-button'));
    expect(promoteButton).toBeTruthy();
  });

  it('hides the Promote button for inactive users', async () => {
    component.tableState = new TableState();
    fixture.componentRef.setInput('users', [
      { doc: { ...mockUser, isUserAdmin: false, roles: [] } }
    ]);
    fixture.detectChanges();
    await fixture.whenStable();

    const promoteButton = fixture.debugElement.query(By.css('.km-promote-button'));
    expect(promoteButton).toBeNull();
  });

  it('shows the Action column only where admins can act on local users', () => {
    component.tableState = new TableState();
    expect(component.columns).toContain('action');

    component.tableState = { ...new TableState(), filterType: 'associated' };
    expect(component.columns).not.toContain('action');

    component.isDialog = true;
    component.tableState = new TableState();
    expect(component.columns).not.toContain('action');
    expect(component.columns).toContain('select');
  });

  it('opens a profile from the keyboard on the member name', async () => {
    component.tableState = new TableState();
    fixture.componentRef.setInput('users', [
      { doc: { ...mockUser, isUserAdmin: false, roles: [ 'learner' ] }, fullName: 'John Doe' }
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    const openProfile = vi.spyOn(component, 'gotoProfileView').mockImplementation(() => {});

    const name: HTMLElement = fixture.debugElement.query(By.css('.km-profile-link')).nativeElement;
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(name.getAttribute('role')).toBe('button');
    expect(name.getAttribute('tabindex')).toBe('0');
    expect(openProfile).toHaveBeenCalledWith(mockUser.name);
  });
});
