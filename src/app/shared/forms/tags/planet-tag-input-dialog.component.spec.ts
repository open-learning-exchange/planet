import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { UserService } from '@shared/auth/user.service';
import { DialogsFormService } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

import { ValidatorService } from '../../../validators/validator.service';
import { PlanetTagInputDialogComponent } from './planet-tag-input-dialog.component';
import { TagsService } from './tags.service';

describe('PlanetTagInputDialogComponent', () => {
  let fixture: ComponentFixture<PlanetTagInputDialogComponent>;
  let component: PlanetTagInputDialogComponent;
  const dialogRef = { close: vi.fn() };
  const tagUpdate = vi.fn();

  const subTags = [ { _id: 'parent_a', name: 'sub a' }, { _id: 'parent_b', name: 'sub b' } ];
  const tags = [ { _id: 'parent', name: 'parent', subTags }, { _id: 'single', name: 'single', subTags: [] } ];

  const createComponent = (mode: 'add' | 'filter', startingTags: any[] = []) => {
    TestBed.configureTestingModule({
      imports: [ PlanetTagInputDialogComponent, NoopAnimationsModule ],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: {
          tags, startingTags, mode, selectMany: mode === 'add', db: 'resources', tagUpdate, initTags: vi.fn(), reset: vi.fn()
        } },
        { provide: UserService, useValue: { get: () => ({}), userChange$: of({}), doesUserHaveRole: () => false } },
        { provide: TagsService, useValue: { filterTags: TagsService.prototype.filterTags } },
        { provide: ValidatorService, useValue: {} },
        { provide: PlanetMessageService, useValue: {} },
        { provide: DialogsFormService, useValue: {} },
        { provide: DialogsLoadingService, useValue: {} },
        { provide: MatDialog, useValue: {} }
      ]
    });
    fixture = TestBed.createComponent(PlanetTagInputDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    vi.clearAllMocks();
  };

  const row = (name: string): HTMLElement => Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('mat-list-item'))
    .find(item => item.textContent.includes(name));

  it('filters by a collection that has subcollections', () => {
    createComponent('filter');
    row('parent').click();

    expect(tagUpdate).toHaveBeenCalledExactlyOnceWith('parent', true, true);
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
  });

  it.each([ 'add', 'filter' ] as const)('only shows the subcollections from the toggle button in %s mode', (mode) => {
    createComponent(mode);
    expect(row('sub a')).toBeUndefined();

    row('parent').querySelector<HTMLElement>('[aria-expanded]').click();
    fixture.detectChanges();

    expect(row('sub a')).toBeDefined();
    expect(tagUpdate).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('opens a collection listed for its matching subcollections', () => {
    createComponent('filter');
    component.updateFilter('sub');
    fixture.detectChanges();

    expect(row('sub a')).toBeDefined();
  });

  it('adds a collection without its subcollections', () => {
    createComponent('add');
    row('parent').querySelector<HTMLElement>('input[aria-label="parent"]').click();

    expect(tagUpdate).toHaveBeenCalledExactlyOnceWith('parent', true, false);
  });

  it('adds the collection along with its subcollection', () => {
    createComponent('add');
    component.tagChange('parent_a', { parentTag: tags[0] });

    expect(tagUpdate.mock.calls).toEqual([ [ 'parent_a', true, false ], [ 'parent', true, false ] ]);
  });

  it('keeps the collection when a search hides its other selected subcollections', () => {
    createComponent('add', [ 'parent', 'parent_a', 'parent_b' ]);
    component.updateFilter('sub a');
    fixture.detectChanges();
    row('sub a').click();

    expect(tagUpdate).toHaveBeenCalledExactlyOnceWith('parent_a', false, false);
  });

  it('removes the selected subcollections with their collection', () => {
    createComponent('add', [ 'parent', { tagId: 'parent_a', indeterminate: true } ]);
    row('parent').click();

    expect(tagUpdate.mock.calls).toEqual([ [ 'parent', false, false ], [ 'parent_a', false, false ] ]);
    expect(component.okClickValue.indeterminate).toEqual([]);
  });
});
