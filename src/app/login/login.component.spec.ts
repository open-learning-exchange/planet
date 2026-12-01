import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';

import { CouchService } from '@shared/database/couchdb.service';
import { MaterialModule } from '@shared/material.module';

import { LoginComponent } from './login.component';

describe('Login', () => {

  // let spy: any;

  const setup = () => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule.withRoutes([]), FormsModule, CommonModule, MaterialModule, BrowserAnimationsModule, LoginComponent],
      providers: [CouchService, provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
    });
    const fixture = TestBed.createComponent(LoginComponent);
    const comp = fixture.componentInstance;
    /*de = fixture.debugElement.query(By.css('#login-status')),
      statusElement = de.nativeElement,
      couchService = fixture.debugElement.injector.get(CouchService),
      testModel = { name: 'test', password: 'password', repeatPassword: 'password' };*/
    return { fixture, comp, /*statusElement, couchService, testModel*/ };
  };
  /*
  it('Should be a LoginComponent', () => {
    const { comp } = setup();
    expect(comp instanceof LoginComponent).toBe(true, 'Should create AppComponent');
  });

  it('Should have a createMode property', () => {
    const { comp } = setup();
    expect(comp.createMode).toBe(false, 'createMode property is false by default');
  });

  it('Should display create user message', () => {
    const { fixture, comp, statusElement, couchService, testModel } = setup();
    spy = spyOn(couchService, 'put').and.returnValue(of({ id: 'org.couchdb.user:' + testModel.name }));
    comp.createUser(testModel);
    fixture.whenStable().then(() => {
      fixture.detectChanges();
      expect(statusElement.textContent).toBe('User created: ' + testModel.name, 'Create user message displays correctly');
    });
  });

  it('Should reject nonmatching passwords', () => {
    const { fixture, comp, statusElement, couchService, testModel } = setup();
    testModel.repeatPassword = 'passwor';
    comp.createUser(testModel);
    fixture.detectChanges();
    expect(statusElement.textContent).toBe('Passwords do not match', 'Create user message displays correctly');
  });

  it('Should greet users', () => {
    const { fixture, comp, statusElement, couchService, testModel } = setup();
    spy = spyOn(couchService, 'post').and.returnValue(Promise.resolve({name: testModel.name}));
    comp.login(testModel);
    fixture.whenStable().then(() => {
      fixture.detectChanges();
      expect(statusElement.textContent).toBe('Hi, ' + testModel.name + '!', 'Create user message displays correctly');
    });
  });

  it('Should message when user & password do not match', () => {
    const { fixture, comp, statusElement, couchService, testModel } = setup();
    spy = spyOn(couchService, 'post').and.returnValue(Rx.Observable.throw({ Error }));
    comp.login(testModel);
    fixture.whenStable().then(() => {
      fixture.detectChanges();
      expect(statusElement.textContent).toBe('Username and/or password do not match');
    });
  });
  */
});
