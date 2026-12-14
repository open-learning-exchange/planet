import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';

import { ResourcesAddComponent } from './resources-add.component';
import { ResourcesService } from './resources.service';
import { ValidatorService } from '../validators/validator.service';

describe('ResourcesAddComponent cover saving', () => {
  const cover = { 'cover/photo.jpg': { stub: true, content_type: 'image/jpeg', length: 4000 } };
  let component: ResourcesAddComponent;

  const withCover = (resource: any, newFileNames: string[]) => (component as any).withCover(resource, newFileNames);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: {} },
        { provide: ActivatedRoute, useValue: {} },
        { provide: CouchService, useValue: { randomId: () => 'new-id' } },
        { provide: ValidatorService, useValue: {} },
        { provide: UserService, useValue: {} },
        { provide: PlanetMessageService, useValue: {} },
        { provide: StateService, useValue: {} },
        { provide: ResourcesService, useValue: {} }
      ]
    });
    component = TestBed.createComponent(ResourcesAddComponent).componentInstance;
    component.existingResource = { doc: { coverFileName: 'cover/photo.jpg', _attachments: { ...cover, 'old.pdf': { stub: true } } } };
    component.onCoverStateChange({ retained: [ { name: 'cover/photo.jpg' } ], removed: [], added: [] });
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
    // jsdom never loads an image, so make it fail at once and normalizeImage keeps the small original
    vi.spyOn(window, 'Image').mockImplementation(function(this: any) {
      Object.defineProperty(this, 'src', { set: () => setTimeout(() => this.onerror()) });
    } as any);
    URL.createObjectURL = vi.fn().mockReturnValue('blob:cover');
    URL.revokeObjectURL = vi.fn();
    const file = new File([ 'img' ], 'photo.png', { type: 'image/png' });
    component.onCoverStateChange({
      retained: [], removed: [], added: [ { file, originalName: file.name, safeName: file.name, contentType: file.type } ]
    });
    component.existingResource = { doc: { _attachments: { 'lesson.pdf': { stub: true } } } };
    const doc = await withCover({ _id: 'r1', _attachments: { 'lesson.pdf': { stub: true } } }, []);
    expect(doc.coverFileName).toBe('cover/photo.png');
    expect(Object.keys(doc._attachments).sort()).toEqual([ 'cover/photo.png', 'lesson.pdf' ]);
    expect(doc.openWhichFile).toBe('lesson.pdf');
  });

  it('drops a removed cover and leaves a package start file alone', async () => {
    component.onCoverStateChange({ retained: [], removed: [ { name: 'cover/photo.jpg' } ], added: [] });
    const resource = { _id: 'r1', openWhichFile: 'index.html', _attachments: { ...cover, 'index.html': {}, 'app.js': {} } };
    const doc = await withCover(resource, []);
    expect(doc.coverFileName).toBeUndefined();
    expect(Object.keys(doc._attachments)).toEqual([ 'index.html', 'app.js' ]);
    expect(doc.openWhichFile).toBe('index.html');
  });

  it('points openWhichFile at a replacing file when the cover is removed in the same save', async () => {
    component.onCoverStateChange({ retained: [], removed: [ { name: 'cover/photo.jpg' } ], added: [] });
    const doc = await withCover({ _id: 'r1', openWhichFile: 'old.pdf', filename: 'new.pdf', _attachments: {} }, [ 'new.pdf' ]);
    expect(doc.coverFileName).toBeUndefined();
    expect(doc._attachments).toBeUndefined();
    expect(doc.openWhichFile).toBe('new.pdf');
  });

});
