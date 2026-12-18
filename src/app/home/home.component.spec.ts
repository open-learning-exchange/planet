import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { Router, NavigationEnd, NavigationSkipped, NavigationSkippedCode } from '@angular/router';
import { CommonModule } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { AnimationEvent } from '@angular/animations';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { MaterialModule } from '@shared/material.module';
import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { AuthService } from '@shared/auth/auth.service';
import { DEFAULT_DEVICE_BREAKPOINTS, SHORT_VIEWPORT_QUERY } from '@shared/ui/device-info.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { UploadService } from '@shared/uploads/upload.service';

import { HomeComponent } from './home.component';

describe('Home', () => {

  let activeFixture: ComponentFixture<HomeComponent>;
  const mobileQuery = `(max-width: ${DEFAULT_DEVICE_BREAKPOINTS.mobile}px)`;

  const setup = (matchingQueries: string[] = []) => {
    const routerEvents = new Subject<NavigationEnd | NavigationSkipped>();
    const breakpoints$ = new BehaviorSubject({ matches: true });
    TestBed.configureTestingModule({
      imports: [ RouterTestingModule, BrowserAnimationsModule, CommonModule, MaterialModule, HomeComponent ],
      providers: [
        CouchService,
        UserService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        {
          provide: BreakpointObserver,
          useValue: { observe: () => breakpoints$, isMatched: (query: string) => matchingQueries.includes(query) }
        }
      ]
    });
    TestBed.overrideComponent(HomeComponent, {
      set: {
        template: `
          <mat-toolbar #toolbar></mat-toolbar>
          <mat-sidenav-container #content>
            @if (usesOverlayNav()) {
              <mat-sidenav #mobileSidenav mode="over"></mat-sidenav>
            } @else {
              <mat-sidenav mode="side" opened></mat-sidenav>
            }
            <mat-sidenav-content></mat-sidenav-content>
          </mat-sidenav-container>
        `
      }
    });
    const router = TestBed.inject(Router);
    Object.defineProperty(router, 'events', { value: routerEvents.asObservable(), configurable: true });
    const fixture = TestBed.createComponent(HomeComponent);
    const comp = fixture.componentInstance;
    activeFixture = fixture;
    return { fixture, comp, routerEvents, matchingQueries, breakpoints$ };
  };

  // Renders a real drawer without unrelated navigation directives.
  const renderNav = (isMobile: boolean, isShortViewport = false) => {
    const context = setup([ ...(isMobile ? [ mobileQuery ] : []), ...(isShortViewport ? [ SHORT_VIEWPORT_QUERY ] : []) ]);
    context.fixture.detectChanges();
    return context;
  };

  const navigationEnd = (url: string) => new NavigationEnd(1, url, url);

  const sameUrlSkipped = (url: string) => new NavigationSkipped(
    2, url, 'Navigation to the current URL was ignored', NavigationSkippedCode.IgnoredSameUrlNavigation
  );

  afterEach(() => {
    activeFixture?.destroy();
    activeFixture = undefined;
  });

  it('Should be a HomeComponent', () => {
    const { comp } = setup();
    expect(comp instanceof HomeComponent).toBe(true);
  });

  it('should close the mobile nav when a new page is selected', () => {
    const { fixture, comp, routerEvents } = renderNav(true);
    comp.toggleNav();
    fixture.detectChanges();
    expect(comp.mobileSidenav.opened).toBe(true);

    routerEvents.next(navigationEnd('/courses'));

    expect(comp.mobileSidenav.opened).toBe(false);
  });

  it('should close the mobile nav when the current page is re-selected', () => {
    const { fixture, comp, routerEvents } = renderNav(true);
    comp.toggleNav();
    fixture.detectChanges();

    routerEvents.next(sameUrlSkipped('/'));

    expect(comp.mobileSidenav.opened).toBe(false);
  });

  it('should close the mobile nav when query parameters change', () => {
    const { fixture, comp, routerEvents } = renderNav(true);
    comp.toggleNav();
    fixture.detectChanges();

    routerEvents.next(navigationEnd('/courses?page=2'));

    expect(comp.mobileSidenav.opened).toBe(false);
  });

  it('should leave the desktop nav rail alone on navigation', () => {
    const { comp, routerEvents } = renderNav(false);
    comp.toggleNav();

    routerEvents.next(navigationEnd('/courses'));

    expect(comp.sidenavState).toBe('open');
    expect(comp.mobileSidenav).toBeUndefined();
  });

  it('should not start the content margin interval for the mobile overlay nav', () => {
    const { comp } = renderNav(true);

    comp.toggleNav();
    comp.toggleNav();

    expect(comp.animDisp).toBeUndefined();
  });

  it('should stop the content margin interval only when the current toggle finishes or the side nav goes away', () => {
    const { comp } = renderNav(false);

    comp.toggleNav();
    expect(comp.animDisp.closed).toBe(false);
    const firstRun = comp.animDisp;
    comp.toggleNav();

    expect(firstRun.closed).toBe(true);
    comp.sidenavAnimationDone({ toState: 'open' } as AnimationEvent);
    expect(comp.animDisp.closed).toBe(false);
    comp.sidenavAnimationDone({ toState: 'closed' } as AnimationEvent);
    expect(comp.animDisp.closed).toBe(true);
    comp.toggleNav();
    comp.sidenavAnimationDone({ toState: 'void' } as AnimationEvent);
    expect(comp.animDisp.closed).toBe(true);
  });

  it('should re-measure the content margins after the shown nav changes', () => {
    const { fixture, comp, matchingQueries, breakpoints$ } = renderNav(false);
    const updateContentMargins = vi.spyOn(comp['mainContent'], 'updateContentMargins');

    matchingQueries.push(mobileQuery);
    breakpoints$.next({ matches: true });
    fixture.detectChanges();

    expect(updateContentMargins).toHaveBeenCalled();
  });

  it('should close the overlay nav on navigation when the viewport is only short', () => {
    const { fixture, comp, routerEvents } = renderNav(false, true);
    comp.toggleNav();
    fixture.detectChanges();
    expect(comp.mobileSidenav.opened).toBe(true);

    routerEvents.next(navigationEnd('/courses'));

    expect(comp.mobileSidenav.opened).toBe(false);
  });

  it('should force the modern toolbar on a short viewport that has room for the classic links', () => {
    const { comp } = renderNav(false, true);
    comp.classicToolbarWidth = 0;

    comp.syncToolbarLayout();

    expect(comp.forceModern).toBe(true);
  });

  it('should force the modern toolbar when a phone has zoomed out to fit the classic links', () => {
    const { comp } = renderNav(false);
    const clientWidth = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(390);
    const innerWidth = vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(930);
    comp.classicToolbarWidth = 930;

    comp.syncToolbarLayout();

    expect(comp.forceModern).toBe(true);
    clientWidth.mockRestore();
    innerWidth.mockRestore();
  });

  it('should stop closing the nav once the component is destroyed', () => {
    const { comp, routerEvents } = renderNav(true);
    comp.toggleNav();
    comp.ngOnDestroy();
    const close = vi.spyOn(comp.mobileSidenav, 'close');

    routerEvents.next(navigationEnd('/courses'));

    expect(close).not.toHaveBeenCalled();
  });

  // Shared state makes reading the user after unset() fail the test.
  const setupLogout = (parentDelete, { user = { name: 'admin' }, configuration = {} }: any = {}) => {
    const { comp } = setup();
    let currentUser: any = user;
    vi.spyOn(TestBed.inject(StateService), 'configuration', 'get').mockReturnValue({
      adminName: 'admin@community', parentDomain: 'parent.example', planetType: 'community', ...configuration
    });
    const userService = TestBed.inject(UserService);
    vi.spyOn(userService, 'get').mockImplementation(() => currentUser);
    vi.spyOn(userService, 'endSessionLog').mockReturnValue(of({}));
    vi.spyOn(TestBed.inject(AuthService), 'logout').mockReturnValue(of([]));
    const unset = vi.spyOn(userService, 'unset').mockImplementation(() => currentUser = { name: '' });
    const deleteSession = vi.spyOn(TestBed.inject(CouchService), 'delete').mockReturnValue(parentDelete);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    return { comp, unset, deleteSession, navigate };
  };

  it('should unset the user and navigate while the parent session delete is still pending', () => {
    const parentDelete = new Subject<any>();
    const { comp, unset, deleteSession, navigate } = setupLogout(parentDelete);

    comp.logoutClick();

    expect(deleteSession).toHaveBeenCalledWith('_session', { withCredentials: true, domain: 'parent.example' });
    expect(parentDelete.observers.length).toBe(1);
    expect(unset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith([ '/' ], {});
  });

  it('should keep the member logged in while an upload still needs the session', () => {
    const { comp, unset } = setupLogout(new Subject<any>(), { user: { name: 'learner' } });
    const alert = vi.spyOn(TestBed.inject(PlanetMessageService), 'showAlert').mockImplementation(() => {});
    const uploadService = TestBed.inject(UploadService);
    uploadService.start({ docId: 'res-1', label: 'video.mp4', link: '/resources', bytes: 100, save: () => new Subject() });

    comp.logoutClick();

    expect(alert).toHaveBeenCalled();
    expect(unset).not.toHaveBeenCalled();
    expect(uploadService.uploads().length).toBe(1);
  });

  it('should complete logout when the parent session delete fails', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { comp, unset, navigate } = setupLogout(throwError(() => new Error('parent unreachable')));

    comp.logoutClick();

    expect(unset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith([ '/' ], {});
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('should not delete a parent session when the user is not the local admin', () => {
    const { comp, unset, deleteSession, navigate } = setupLogout(new Subject<any>(), { user: { name: 'learner' } });

    comp.logoutClick();

    expect(deleteSession).not.toHaveBeenCalled();
    expect(unset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith([ '/' ], {});
  });

  it('should not delete a parent session on a center, which has no parent', () => {
    const { comp, unset, deleteSession, navigate } = setupLogout(new Subject<any>(), {
      configuration: { adminName: 'admin@center', parentDomain: '', planetType: 'center' }
    });

    comp.logoutClick();

    expect(deleteSession).not.toHaveBeenCalled();
    expect(unset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith([ '/login' ], {});
  });

  it('should complete logout when neither the configuration nor the user carries a name', () => {
    const { comp, unset, deleteSession, navigate } = setupLogout(new Subject<any>(), {
      user: {}, configuration: { adminName: undefined }
    });

    comp.logoutClick();

    expect(deleteSession).not.toHaveBeenCalled();
    expect(unset).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith([ '/' ], {});
  });

});
