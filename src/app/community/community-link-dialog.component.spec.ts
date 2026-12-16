import { FormBuilder } from '@angular/forms';
import { Observable, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CustomValidators } from '../validators/custom-validators';
import { CommunityLinkDialogComponent } from './community-link-dialog.component';

describe('CommunityLinkDialogComponent', () => {
  const createComponent = (link?: any, getLinks: () => Observable<unknown> = () => of({})) => {
    const dialogRef = { close: vi.fn() };
    const data = { link, teamId: 'local@parent', excludeIds: [], getLinks: vi.fn(getLinks) };
    const teamsService = { updateServicesLink: vi.fn(() => of({})), createServicesLink: vi.fn(() => of({})) };
    const dialogsLoadingService = { start: vi.fn(), stop: vi.fn() };
    const planetMessageService = { showMessage: vi.fn(), showAlert: vi.fn() };
    const component = new CommunityLinkDialogComponent(
      dialogRef as any,
      data,
      new FormBuilder().nonNullable,
      teamsService as any,
      planetMessageService as any,
      { isUnique$: vi.fn(() => of(null)) } as any,
      dialogsLoadingService as any
    );
    return { component, data, dialogRef, teamsService, dialogsLoadingService, planetMessageService };
  };

  it('opens an enterprise link on Enterprises with its team already picked', () => {
    const { component } = createComponent({ _id: 'l1', title: 'Shop', route: '/enterprises/view/e1', teamType: 'local', icon: 'work' });

    expect(component.selectedLink).toBe(component.links[1]);
    expect(component.linkForm.controls.route.value).toBe('/enterprises/view/e1');
  });

  it('drops a website link\'s URL check when its target is cleared, keeping the title', () => {
    const { component } = createComponent({ _id: 'l1', title: 'Site', route: 'https://ole.org', teamType: 'social', icon: 'website' });
    const route = component.linkForm.controls.route;
    expect(route.hasAsyncValidator(CustomValidators.validLink)).toBe(true);

    component.clearTarget();

    expect(route.hasAsyncValidator(CustomValidators.validLink)).toBe(false);
    expect(component.linkForm.getRawValue()).toEqual(expect.objectContaining({ title: 'Site', route: '', platform: '' }));
  });

  it('saves an edit over the original link and keeps the wheel up until the links reload', () => {
    const link = { _id: 'l1', _rev: '1-a', title: 'Team', route: '/teams/view/t1', teamType: 'local', icon: 'groups', order: 2 };
    const reload = new Subject<void>();
    const { component, dialogRef, teamsService, dialogsLoadingService } = createComponent(link, () => reload);
    component.linkForm.controls.title.setValue('Team 2');

    component.linkSubmit();

    expect(teamsService.updateServicesLink)
      .toHaveBeenCalledWith(link, expect.objectContaining({ title: 'Team 2', route: '/teams/view/t1' }));
    expect(dialogsLoadingService.stop).not.toHaveBeenCalled();
    reload.next();
    reload.complete();
    expect(dialogRef.close).toHaveBeenCalled();
    expect(dialogsLoadingService.stop).toHaveBeenCalled();
  });

  it('closes after a saved link even when the reload fails, and says to reload', () => {
    const { component, dialogRef, planetMessageService } = createComponent(undefined, () => throwError(() => new Error('offline')));

    component.linkSubmit();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(planetMessageService.showAlert).toHaveBeenCalledWith(expect.stringContaining('Reload the page'));
  });
});
