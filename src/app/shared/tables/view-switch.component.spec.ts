import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { DeviceInfoService } from '@shared/ui/device-info.service';

import { ViewSwitchComponent } from './view-switch.component';

describe('ViewSwitchComponent', () => {
  const views = [
    { value: 'responses', label: 'Responses', icon: 'view_list' },
    { value: 'charts', label: 'Charts', icon: 'insert_chart' }
  ];

  const render = (isMobile: boolean) => {
    TestBed.configureTestingModule({
      imports: [ ViewSwitchComponent ],
      providers: [ { provide: DeviceInfoService, useValue: { isMobile: signal(isMobile) } } ]
    });
    const fixture: ComponentFixture<ViewSwitchComponent> = TestBed.createComponent(ViewSwitchComponent);
    fixture.componentRef.setInput('views', views);
    fixture.componentRef.setInput('value', 'responses');
    const picked = vi.fn();
    fixture.componentInstance.valueChange.subscribe(picked);
    fixture.detectChanges();
    return { fixture, picked, element: fixture.nativeElement as HTMLElement };
  };

  const menuItems = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));

  it('shows every view as a toggle above phone width', () => {
    const { element, picked } = render(false);

    const toggles = Array.from(element.querySelectorAll<HTMLButtonElement>('mat-button-toggle button'));
    expect(toggles.map(toggle => toggle.textContent.trim())).toEqual([ 'Responses', 'Charts' ]);
    expect(element.querySelector('button[mat-fab]')).toBeNull();

    toggles[1].click();
    expect(picked).toHaveBeenCalledWith('charts');
  });

  it('on phones shows one button naming the current view, which opens the others', () => {
    const { element, fixture, picked } = render(true);

    const fab = element.querySelector<HTMLButtonElement>('button[mat-fab]');
    expect(element.querySelector('mat-button-toggle-group')).toBeNull();
    expect(fab.textContent).toContain('Responses');

    fab.click();
    fixture.detectChanges();
    expect(menuItems().map(item => item.getAttribute('aria-checked'))).toEqual([ 'true', 'false' ]);
    expect(menuItems()[1].textContent).toContain('Charts');

    menuItems()[1].click();
    expect(picked).toHaveBeenCalledWith('charts');
  });

  it('does not report the view that is already showing', () => {
    const { element, fixture, picked } = render(true);

    element.querySelector<HTMLButtonElement>('button[mat-fab]').click();
    fixture.detectChanges();
    menuItems()[0].click();

    expect(picked).not.toHaveBeenCalled();
  });
});
