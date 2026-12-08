import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { PouchAuthService } from '@shared/database/pouch-auth.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';

import { ValidatorService } from '../validators/validator.service';
import { LoginTasksService } from './login-tasks.service';
import { LoginFormComponent } from './login-form.component';

describe('LoginFormComponent', () => {
  const couchService = {
    datePlaceholder: {},
    put: vi.fn(),
    updateDocument: vi.fn()
  };
  const pouchAuthService = { login: vi.fn(), signup: vi.fn() };
  const userService = { setUserAndShelf: vi.fn(), findUserDoc: vi.fn() };
  const loginTasksService = { runPostLoginTasks: vi.fn(), postLoginTasks$: vi.fn() };
  const planetMessageService = { showAlert: vi.fn(), showMessage: vi.fn() };

  const setup = ({ isDialog = false, createMode = false, autoAccept = true } = {}) => {
    const configuration = { planetType: 'community', code: 'here', parentCode: 'nation', autoAccept };
    TestBed.configureTestingModule({
      imports: [ LoginFormComponent ],
      providers: [
        provideRouter([]),
        { provide: CouchService, useValue: couchService },
        { provide: PouchAuthService, useValue: pouchAuthService },
        { provide: UserService, useValue: userService },
        { provide: LoginTasksService, useValue: loginTasksService },
        { provide: PlanetMessageService, useValue: planetMessageService },
        { provide: StateService, useValue: { configuration } },
        { provide: ValidatorService, useValue: { isUnique$: () => of(null) } }
      ]
    });
    const fixture = TestBed.createComponent(LoginFormComponent);
    const component = fixture.componentInstance;
    component.isDialog = isDialog;
    component.createMode = createMode;
    fixture.detectChanges();
    vi.spyOn(component.loginEvent, 'emit');
    return { component, configuration, router: TestBed.inject(Router) };
  };

  const submit = (component: LoginFormComponent) => {
    (component.userForm as FormGroup).patchValue({ name: 'ann', password: 'pw', repeatPassword: 'pw' });
    component.onSubmit();
  };

  beforeEach(() => {
    vi.clearAllMocks();
    couchService.put.mockReturnValue(of({ id: 'org.couchdb.user:ann' }));
    couchService.updateDocument.mockReturnValue(of({}));
    pouchAuthService.login.mockReturnValue(of({ name: 'ann', roles: [] }));
    userService.setUserAndShelf.mockReturnValue(of(true));
    loginTasksService.postLoginTasks$.mockReturnValue(of({}));
  });

  it('refuses an archived member in the login dialog', () => {
    userService.setUserAndShelf.mockReturnValue(throwError(() => ({ isArchived: true })));
    const { component } = setup({ isDialog: true });

    submit(component);

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('Member ann is not registered');
    expect(component.loginEvent.emit).not.toHaveBeenCalled();
    expect(userService.findUserDoc).not.toHaveBeenCalled();
  });

  it('refuses an archived member on the login page, where the guard reads their doc', async () => {
    const { component, router } = setup();
    vi.spyOn(router, 'navigateByUrl').mockRejectedValue({ isArchived: true });

    submit(component);

    await vi.waitFor(() => expect(planetMessageService.showAlert).toHaveBeenCalledWith('Member ann is not registered'));
    expect(loginTasksService.postLoginTasks$).not.toHaveBeenCalled();
  });

  it('signs a member in on the login page and runs the post-login tasks', async () => {
    const { component, configuration, router } = setup();
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    submit(component);

    await vi.waitFor(() => expect(component.loginEvent.emit).toHaveBeenCalledWith('loggedIn'));
    expect(loginTasksService.postLoginTasks$).toHaveBeenCalledWith('ann', 'pw', false, 'org.couchdb.user:ann', configuration);
  });

  it('sends nothing while the form is invalid', () => {
    const { component } = setup();

    component.onSubmit();

    expect(pouchAuthService.login).not.toHaveBeenCalled();
    expect(pouchAuthService.signup).not.toHaveBeenCalled();
  });

  it.each([
    [ true, [ 'learner' ] ],
    [ false, [] ]
  ])('signs up with autoAccept %s, then creates the shelf, welcomes and logs in', (autoAccept, roles) => {
    pouchAuthService.signup.mockReturnValue(of({}));
    const { component, configuration } = setup({ isDialog: true, createMode: true, autoAccept });

    submit(component);

    expect(pouchAuthService.signup).toHaveBeenCalledWith('ann', 'pw', expect.objectContaining({ roles }));
    expect(couchService.put).toHaveBeenCalledWith('shelf/org.couchdb.user:ann', {});
    expect(couchService.updateDocument).toHaveBeenCalledWith(
      'notifications', expect.objectContaining({ user: 'org.couchdb.user:ann', type: 'register' })
    );
    expect(loginTasksService.runPostLoginTasks).toHaveBeenCalledWith('ann', 'pw', true, 'org.couchdb.user:ann', configuration);
  });

  it('alerts when signing up fails', () => {
    pouchAuthService.signup.mockReturnValue(throwError(() => 'conflict'));
    const { component } = setup({ isDialog: true, createMode: true });

    submit(component);

    expect(planetMessageService.showAlert).toHaveBeenCalledWith('An error occurred please try again');
    expect(pouchAuthService.login).not.toHaveBeenCalled();
  });

  it.each([
    [ 'the member exists', of({ name: 'ann' }), 'Username and/or password do not match' ],
    [ 'there is no such member', of(undefined), 'Member ann is not registered' ],
    [ 'Planet cannot be reached', throwError(() => ({ status: 0 })), 'There was an error connecting to Planet' ]
  ])('after a failed login, looks the member up and alerts when %s', (_, findResult, message) => {
    pouchAuthService.login.mockReturnValue(throwError(() => 'unauthorized'));
    userService.findUserDoc.mockReturnValue(findResult);
    const { component } = setup({ isDialog: true });

    submit(component);

    expect(userService.findUserDoc).toHaveBeenCalledWith('ann');
    expect(planetMessageService.showAlert).toHaveBeenCalledWith(message);
  });

  it('switches to the sign-up form in place inside the dialog', () => {
    const { component, router } = setup({ isDialog: true });
    vi.spyOn(router, 'navigate');

    component.toggleMode();

    expect(component.createMode).toBe(true);
    expect(component.userForm.contains('repeatPassword')).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('navigates to the sign-up page outside the dialog', () => {
    const { component, router } = setup();
    vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.toggleMode();

    expect(router.navigate).toHaveBeenCalledWith([ '/login/newmember' ]);
  });
});
