import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { UploadService } from '@shared/uploads/upload.service';

import { ResourcesAddComponent } from './resources-add.component';
import { ResourcesService } from './resources.service';
import { ValidatorService } from '../validators/validator.service';

describe('ResourcesAddComponent cover saving', () => {
  const cover = { 'cover/photo.jpg': { stub: true, content_type: 'image/jpeg', length: 4000 } };
  let component: ResourcesAddComponent;
  const uploadService = { start: vi.fn(), isPending: () => false };

  const withCover = (resource: any, newFileNames: string[]) => (component as any).withCover(resource, newFileNames);
  const setCover = (state: any) => (component as any).coverState = state;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: {} },
        { provide: ActivatedRoute, useValue: {} },
        { provide: CouchService, useValue: { randomId: () => 'new-id' } },
        { provide: ValidatorService, useValue: {} },
        { provide: UserService, useValue: {} },
        { provide: PlanetMessageService, useValue: { showMessage: vi.fn() } },
        { provide: StateService, useValue: {} },
        { provide: ResourcesService, useValue: {} },
        { provide: UploadService, useValue: uploadService }
      ]
    });
    component = TestBed.createComponent(ResourcesAddComponent).componentInstance;
    component.existingResource = { doc: { coverFileName: 'cover/photo.jpg', _attachments: { ...cover, 'old.pdf': { stub: true } } } };
    setCover({ retained: [ { name: 'cover/photo.jpg' } ], removed: [], added: [] });
  });

  it('keeps the cover and points older Planets at the new file when the file is replaced', async () => {
    const doc = await withCover({ _id: 'r1', filename: 'new.pdf', _attachments: {} }, [ 'new.pdf' ]);
    expect(doc._attachments).toEqual(cover);
    expect(doc.coverFileName).toBe('cover/photo.jpg');
    expect(doc.openWhichFile).toBe('new.pdf');
  });

  it('keeps the cover when the file is removed', async () => {
    const doc = await withCover({ _id: 'r1', _rev: '2-a', title: 'Lesson' }, []);
    expect(doc._attachments).toEqual(cover);
    expect(doc.openWhichFile).toBeUndefined();
  });

  it('saves a new cover in the cover folder', async () => {
    vi.spyOn(window, 'Image').mockImplementation(function(this: any) {
      Object.defineProperty(this, 'src', { set: () => setTimeout(() => this.onerror()) });
    } as any);
    URL.createObjectURL = vi.fn().mockReturnValue('blob:cover');
    URL.revokeObjectURL = vi.fn();
    const file = new File([ 'img' ], 'photo.png', { type: 'image/png' });
    setCover({
      retained: [], removed: [], added: [ { file, originalName: file.name, safeName: file.name, contentType: file.type } ]
    });
    component.existingResource = { doc: { _attachments: { 'lesson.pdf': { stub: true } } } };
    const doc = await withCover({ _id: 'r1', _attachments: { 'lesson.pdf': { stub: true } } }, []);
    expect(doc.coverFileName).toBe('cover/photo.png');
    expect(Object.keys(doc._attachments).sort()).toEqual([ 'cover/photo.png', 'lesson.pdf' ]);
    expect(doc.openWhichFile).toBe('lesson.pdf');
  });

  it('drops a removed cover and leaves a package start file alone', async () => {
    setCover({ retained: [], removed: [ { name: 'cover/photo.jpg' } ], added: [] });
    const resource = { _id: 'r1', openWhichFile: 'index.html', _attachments: { ...cover, 'index.html': {}, 'app.js': {} } };
    const doc = await withCover(resource, []);
    expect(doc.coverFileName).toBeUndefined();
    expect(Object.keys(doc._attachments)).toEqual([ 'index.html', 'app.js' ]);
    expect(doc.openWhichFile).toBe('index.html');
  });

  it('points openWhichFile at a replacing file when the cover is removed in the same save', async () => {
    setCover({ retained: [], removed: [ { name: 'cover/photo.jpg' } ], added: [] });
    const doc = await withCover({ _id: 'r1', openWhichFile: 'old.pdf', filename: 'new.pdf', _attachments: {} }, [ 'new.pdf' ]);
    expect(doc.coverFileName).toBeUndefined();
    expect(doc._attachments).toBeUndefined();
    expect(doc.openWhichFile).toBe('new.pdf');
  });

  it('uploads the cover with the file but hands the dialog a doc without it', async () => {
    const file = new File([ 'pdf' ], 'new.pdf');
    const updateResource = vi.spyOn(component, 'updateResource').mockReturnValue(of({}));
    const handedBack = vi.fn();
    vi.spyOn(component, 'createFileObs').mockReturnValue(of({ resource: { _attachments: {} }, files: { 'new.pdf': file } }));
    vi.spyOn(component as any, 'captureInitialState').mockImplementation(() => undefined);
    component.resourceForm = { valid: true, value: { title: 'Lesson' } } as any;
    component.tags = { value: [] } as any;
    component.isDialog = true;
    component.afterSubmit.subscribe(handedBack);

    component.onSubmit();
    await vi.waitFor(() => expect(uploadService.start).toHaveBeenCalledTimes(1));
    uploadService.start.mock.calls[0][0].save(() => undefined).subscribe();

    expect(updateResource).toHaveBeenCalledWith(
      expect.objectContaining({ _attachments: cover }), { 'new.pdf': file }, expect.any(Function)
    );
    expect(handedBack.mock.calls[0][0].doc._attachments).toEqual({});
  });

});
