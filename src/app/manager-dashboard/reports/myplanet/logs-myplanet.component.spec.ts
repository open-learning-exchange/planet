import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CouchService } from '@shared/database/couchdb.service';
import { CsvService } from '@shared/export/csv.service';
import { StateService } from '@shared/state.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

import { ManagerService } from '../../manager.service';
import { endOfDay } from '../reports.utils';
import { ReportsService } from '../reports.service';
import { LogsMyPlanetComponent } from './logs-myplanet.component';

describe('LogsMyPlanetComponent', () => {
  const now = new Date(2026, 5, 15, 12);
  const earliest = new Date(2024, 8, 1).getTime();
  const log = (type: string, version = '1.0') => ({ type, version, createdOn: 'local', time: `${now.getTime()}` });
  let component: LogsMyPlanetComponent;
  let couchService: { findAll: ReturnType<typeof vi.fn>, findPage: ReturnType<typeof vi.fn> };
  let messageService: { showAlert: ReturnType<typeof vi.fn> };
  const shownTypes = () => component.apklogs.flatMap(planet => planet.children.map(child => child.type));
  const lastRange = () => couchService.findAll.mock.lastCall[1].selector.time;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    couchService = {
      findAll: vi.fn(() => of([ log('anr'), log('new login', '2.0') ])),
      findPage: vi.fn(() => of({ docs: [ { time: `${earliest}` } ] }))
    };
    messageService = { showAlert: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ LogsMyPlanetComponent ],
      providers: [
        { provide: CouchService, useValue: couchService },
        { provide: PlanetMessageService, useValue: messageService },
        { provide: ManagerService, useValue: { getChildPlanets: () => of([]) } },
        { provide: StateService, useValue: { configuration: { code: 'local', name: 'Local', planetType: 'community' } } },
        { provide: CsvService, useValue: {} },
        { provide: ReportsService, useFactory: () => new (ReportsService as any)() }
      ]
    }).overrideComponent(LogsMyPlanetComponent, { set: { imports: [], schemas: [ NO_ERRORS_SCHEMA ], template: '' } });
    component = TestBed.createComponent(LogsMyPlanetComponent).componentInstance;
  });

  afterEach(() => vi.useRealTimers());

  it('opens with one request for the last 24 hours, with text bounds', () => {
    component.ngOnInit();

    expect(couchService.findAll).toHaveBeenCalledTimes(1);
    expect(lastRange()).toEqual({
      $gte: `${new Date(2026, 5, 14, 12).getTime()}`,
      $lte: `${endOfDay(now).getTime()}`
    });
    expect(shownTypes()).toEqual([ 'anr', 'new login' ]);
    expect(component.isLoading).toBe(false);
  });

  it('loads from the earliest log for All Time', () => {
    component.ngOnInit();
    component.onTimeFilterChange('all');

    expect(lastRange().$gte).toBe(`${earliest}`);
  });

  it('loads again for new dates but not for the type, version or search', () => {
    component.ngOnInit();
    component.onTypeChange('anr');
    component.onVersionChange('1.0');
    component.filterData('loc');
    expect(couchService.findAll).toHaveBeenCalledTimes(1);

    component.onTimeFilterChange('custom');
    expect(couchService.findAll).toHaveBeenCalledTimes(1);
    const startDate = new Date(2026, 4, 1);
    const endDate = new Date(2026, 4, 2);
    component.filtersForm.setValue({ startDate, endDate });
    vi.runAllTimers();
    expect(couchService.findAll).toHaveBeenCalledTimes(2);
    expect(lastRange()).toEqual({ $gte: `${startDate.getTime()}`, $lte: `${endOfDay(endDate).getTime()}` });
  });

  it('waits for both dates before loading a custom range', () => {
    component.ngOnInit();
    component.onTimeFilterChange('custom');
    component.filtersForm.patchValue({ startDate: null });
    vi.runAllTimers();

    expect(couchService.findAll).toHaveBeenCalledTimes(1);
    expect(component.isLoading).toBe(false);
  });

  it('does not load between the calendar setting a start date and clearing the end date', () => {
    component.ngOnInit();
    component.onTimeFilterChange('custom');
    component.filtersForm.controls.startDate.setValue(new Date(2025, 0, 1));
    component.filtersForm.controls.endDate.setValue(null);
    vi.runAllTimers();

    expect(couchService.findAll).toHaveBeenCalledTimes(1);
  });

  it('loads a custom range chosen before the planets arrive', () => {
    const firstLoad = new Subject<any>();
    couchService.findPage.mockReturnValue(firstLoad);
    component.ngOnInit();
    component.onTimeFilterChange('custom');
    const startDate = new Date(2026, 4, 1);
    component.filtersForm.setValue({ startDate, endDate: new Date(2026, 4, 2) });
    vi.runAllTimers();
    firstLoad.next({ docs: [ { time: `${earliest}` } ] });
    firstLoad.complete();

    expect(lastRange().$gte).toBe(`${startDate.getTime()}`);
    expect(shownTypes()).toEqual([ 'anr', 'new login' ]);
    expect(component.isLoading).toBe(false);
  });

  it('loads a new end date when the start is before the earliest log', () => {
    component.ngOnInit();
    component.onTimeFilterChange('custom');
    const { startDate, endDate } = component.filtersForm.controls;
    startDate.setValidators(() => ({ matDatepickerMin: true }));
    startDate.updateValueAndValidity({ emitEvent: false });
    const newEnd = new Date(2026, 5, 14);
    startDate.setValue(new Date(2023, 0, 1), { emitEvent: false });
    endDate.setValue(newEnd);
    vi.runAllTimers();

    expect(lastRange().$lte).toBe(`${endOfDay(newEnd).getTime()}`);
  });

  it('ignores a slow response for dates that are no longer selected', () => {
    component.ngOnInit();
    const slow = new Subject<any[]>();
    couchService.findAll.mockReturnValueOnce(slow);
    component.onTimeFilterChange('all');
    expect(component.isLoading).toBe(true);
    couchService.findAll.mockReturnValueOnce(of([ log('crash') ]));
    component.onTimeFilterChange('7d');
    slow.next([ log('old') ]);

    expect(shownTypes()).toEqual([ 'crash' ]);
    expect(component.isLoading).toBe(false);
  });

  it('keeps the selected type in the menu when the new dates have none', () => {
    component.ngOnInit();
    component.onTypeChange('anr');
    couchService.findAll.mockReturnValueOnce(of([ log('crash') ]));
    component.onTimeFilterChange('7d');

    expect(component.types).toEqual([ 'anr', 'crash' ]);
    expect(component.isEmpty).toBe(true);
  });

  it('shows an error when a load fails and loads again on the next change', () => {
    component.ngOnInit();
    couchService.findAll.mockReturnValueOnce(throwError(() => new Error('failed')));
    component.onTimeFilterChange('7d');
    expect(messageService.showAlert).toHaveBeenCalledTimes(1);
    expect(component.isLoading).toBe(false);
    expect(shownTypes()).toEqual([]);

    component.onTimeFilterChange('24h');
    expect(shownTypes()).toEqual([ 'anr', 'new login' ]);
  });

  it('opens with a valid earliest date when there are no logs', () => {
    couchService.findPage.mockReturnValue(of({ docs: [] }));
    couchService.findAll.mockReturnValue(of([]));
    component.ngOnInit();

    expect(component.minDate).toEqual(now);
    expect(component.isEmpty).toBe(true);
    expect(component.isLoading).toBe(false);
  });
});
