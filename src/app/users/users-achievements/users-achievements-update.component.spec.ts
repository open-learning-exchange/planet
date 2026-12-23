import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { MatIconTestingModule } from '@angular/material/icon/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNativeDateAdapter } from '@angular/material/core';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { StateService } from '@shared/state.service';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { PlanetStepListComponent } from '@shared/forms/planet-step-list.component';

import { UsersAchievementsUpdateComponent } from './users-achievements-update.component';
import { UsersAchievementsService } from './users-achievements.service';
import { ValidatorService } from '../../validators/validator.service';

describe('UsersAchievementsUpdateComponent', () => {
  let component: UsersAchievementsUpdateComponent;
  let fixture: ComponentFixture<UsersAchievementsUpdateComponent>;
  let dialogMock: any;
  let dialogRefMock: any;
  let couchServiceMock: any;
  let userServiceMock: any;
  let dialogsLoadingServiceMock: any;

  beforeEach(async () => {
    dialogRefMock = { close: vi.fn() };
    dialogMock = { open: vi.fn().mockImplementation(() => dialogRefMock), openDialogs: [] };
    couchServiceMock = {
      get: vi.fn().mockReturnValue(of({})),
      post: vi.fn().mockReturnValue(of({})),
      putDocumentWithFiles: vi.fn().mockReturnValue(of({}))
    };
    dialogsLoadingServiceMock = { start: vi.fn(), stop: vi.fn() };
    userServiceMock = {
      minBirthDate: new Date(1900, 0, 1),
      get: vi.fn().mockReturnValue({ _id: 'user1', name: 'testuser' }),
      updateUser: vi.fn().mockReturnValue(of({}))
    };

    await TestBed.configureTestingModule({
      imports: [
        FormsModule, ReactiveFormsModule, RouterTestingModule, BrowserAnimationsModule,
        MatIconTestingModule, UsersAchievementsUpdateComponent
      ],
      providers: [
        provideNativeDateAdapter(),
        { provide: MatDialog, useValue: dialogMock },
        { provide: CouchService, useValue: couchServiceMock },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {},
              queryParams: {},
              paramMap: { get: () => 'testuser' }
            }
          }
        },
        { provide: UserService, useValue: userServiceMock },
        {
          provide: UsersAchievementsService,
          useValue: {
            getAchievements: vi.fn().mockReturnValue(of({
              _id: 'achievements:user1',
              _rev: '1-abc',
              purpose: '',
              goals: '',
              dateSortOrder: 'asc',
              achievements: [
                { title: 'First Achievement', description: '', link: '', date: '2024-01-01' },
                { title: 'Second Achievement', description: '', link: '', date: '2024-02-01' }
              ],
              references: [],
              links: []
            }))
          }
        },
        { provide: PlanetMessageService, useValue: { showMessage: vi.fn(), showAlert: vi.fn() } },
        { provide: DialogsFormService, useValue: { openDialogsForm: vi.fn() } },
        { provide: DialogsLoadingService, useValue: dialogsLoadingServiceMock },
        { provide: StateService, useValue: { configuration: {} } },
        { provide: ValidatorService, useValue: { notDateInFuture$: vi.fn().mockReturnValue(of(null)) } }
      ]
    }).overrideComponent(PlanetMarkdownTextboxComponent, {
      set: { template: '<div></div>', imports: [] }
    }).compileComponents();
    vi.spyOn(PlanetMarkdownTextboxComponent.prototype, 'ngAfterViewInit').mockImplementation(() => undefined);
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(UsersAchievementsUpdateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('configures deletion confirmation for achievements, references, and links', () => {
    const stepLists = fixture.debugElement.queryAll(By.directive(PlanetStepListComponent))
      .map(element => element.componentInstance as PlanetStepListComponent);

    expect(stepLists).toHaveLength(3);
    expect(stepLists.map(list => list.confirmDelete)).toEqual([ true, true, true ]);
    expect(stepLists.map(list => list.defaultName)).toEqual([ 'Achievement', 'Reference', 'Link' ]);
  });

  it('keeps the date sort when achievement deletion is canceled', () => {
    const achievementList = fixture.debugElement.query(By.directive(PlanetStepListComponent))
      .componentInstance as PlanetStepListComponent;

    expect(component.hasUnsavedChanges).toBe(false);

    achievementList.moveStep({ index: 0, direction: 0, listId: achievementList.listId });
    dialogRefMock.close();

    expect(component.editForm.controls.dateSortOrder.value).toBe('asc');
    expect(component.achievements).toHaveLength(2);
    expect(component.hasUnsavedChanges).toBe(false);
  });

  it('resets the date sort after achievement deletion is confirmed', () => {
    const achievementList = fixture.debugElement.query(By.directive(PlanetStepListComponent))
      .componentInstance as PlanetStepListComponent;

    achievementList.moveStep({ index: 0, direction: 0, listId: achievementList.listId });
    const dialogConfig = dialogMock.open.mock.calls[0][1];
    dialogConfig.data.okClick.onNext();

    expect(component.editForm.controls.dateSortOrder.value).toBe('none');
    expect(component.achievements).toHaveLength(1);
  });

  it('leaves resume state unchanged when removal is canceled', () => {
    const pendingResume = { name: 'replacement.pdf' } as File;
    component.currentResumeFileName = 'resume.pdf';
    component.resumeFile = pendingResume;

    component.removeExistingResume();
    dialogRefMock.close();

    expect(component.currentResumeFileName).toBe('resume.pdf');
    expect(component.resumeMarkedForDeletion).toBe(false);
    expect(component.resumeFile).toBe(pendingResume);
  });

  it('removes the existing resume after confirmation and preserves a pending replacement', () => {
    const pendingResume = { name: 'replacement.pdf' } as File;
    component.currentResumeFileName = 'resume.pdf';
    component.resumeFile = pendingResume;
    component.removeExistingResume();

    expect(dialogMock.open).toHaveBeenCalled();
    const dialogConfig = dialogMock.open.mock.calls[0][1];
    expect(dialogConfig.data.displayName).toBe('resume.pdf');
    expect(dialogConfig.data.spinnerOn).toBe(false);

    dialogConfig.data.okClick.onNext();
    expect(dialogRefMock.close).toHaveBeenCalled();
    expect(component.resumeMarkedForDeletion).toBe(true);
    expect(component.currentResumeFileName).toBe('');
    expect(component.resumeFile).toBe(pendingResume);
  });

  const resume = new File([ '%PDF' ], 'my cv.pdf', { type: 'application/pdf' });

  it('saves the names first, then uploads the resume with its achievements doc in one write', () => {
    component.resumeFile = resume;
    vi.spyOn(component, 'goBack').mockImplementation(() => undefined);

    component.updateAchievements(component.docInfo, component.editForm.value, {});

    expect(userServiceMock.updateUser).toHaveBeenCalledTimes(1);
    expect(couchServiceMock.putDocumentWithFiles).toHaveBeenCalledWith(
      'achievements', expect.objectContaining({ _id: 'user1@undefined', resumeFileName: 'my cv.pdf' }), { 'resume.pdf': resume },
      expect.objectContaining({ onProgress: expect.any(Function) })
    );
    expect(couchServiceMock.post).not.toHaveBeenCalled();
  });

  it('uploads nothing and releases the page when the names fail to save', () => {
    userServiceMock.updateUser.mockReturnValue(throwError(() => ({ status: 500 })));
    component.resumeFile = resume;

    component.updateAchievements(component.docInfo, component.editForm.value, {});

    expect(couchServiceMock.putDocumentWithFiles).not.toHaveBeenCalled();
    expect(dialogsLoadingServiceMock.stop).toHaveBeenCalled();
    expect(component.hasUnsavedChanges).toBe(true);
  });

  it('leaves the profile unsaved and releases the page when the achievements write fails', () => {
    couchServiceMock.post.mockReturnValue(throwError(() => ({ status: 500 })));

    component.updateAchievements(component.docInfo, component.editForm.value, {});

    expect(userServiceMock.updateUser).not.toHaveBeenCalled();
    expect(dialogsLoadingServiceMock.stop).toHaveBeenCalled();
    expect(component.hasUnsavedChanges).toBe(true);
  });

  it('retries with the new revision when the user write fails after the achievements write', () => {
    couchServiceMock.post.mockReturnValue(of({ ok: true, rev: '2-def' }));
    userServiceMock.updateUser.mockReturnValue(throwError(() => ({ status: 500 })));

    component.updateAchievements(component.docInfo, component.editForm.value, {});

    expect(component.docInfo._rev).toBe('2-def');
  });
});
