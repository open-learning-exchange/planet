import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNativeDateAdapter } from '@angular/material/core';

import { CsvService } from '@shared/export/csv.service';

import { ReportsComparisonComponent } from './reports-comparison.component';

describe('ReportsComparisonComponent', () => {
  let fixture: ComponentFixture<ReportsComparisonComponent>;
  const csvService = { exportCSV: vi.fn() };
  // 17 December 2026 is a Thursday
  const today = new Date(2026, 11, 17);
  const at = (month: number, day: number) => new Date(2026, month, day, 12).getTime();
  const login = (user: string, loginTime: number, app = 'planet') => ({ user, loginTime, app });

  const create = (inputs: any = {}) => {
    fixture = TestBed.createComponent(ReportsComparisonComponent);
    const defaults = { logins: [], resourceViews: [], courseViews: [], steps: [], chats: [], voices: [], app: '', members: [], today };
    Object.entries({ ...defaults, ...inputs }).forEach(([ name, value ]) => fixture.componentRef.setInput(name, value));
    fixture.detectChanges();
    return fixture.componentInstance;
  };
  const cardOf = (component: ReportsComparisonComponent, label: string) => component.cards().find(card => card.label === label);

  beforeEach(() => {
    csvService.exportCSV.mockClear();
    TestBed.configureTestingModule({
      imports: [ ReportsComparisonComponent ],
      providers: [ provideNativeDateAdapter(), { provide: CsvService, useValue: csvService } ]
    });
  });

  it('starts on the last complete week, not the one ending today', () => {
    const component = create();

    expect(component.weekEnd()).toEqual(new Date(2026, 11, 10));
    expect(component.compareEnd()).toEqual(new Date(2026, 11, 3));
  });

  it('shows the whole week of any day picked, however old', () => {
    const component = create({ logins: [ login('ada', at(6, 3)), login('ada', at(6, 9)), login('ben', at(6, 10)) ] });

    component.weekDate.set(new Date(2026, 6, 6));

    expect(component.weekEnd()).toEqual(new Date(2026, 6, 9));
    expect(cardOf(component, 'Total Member Visits').current.total).toBe(2);
    expect(cardOf(component, 'Unique Member Visits').current.total).toBe(1);
  });

  it('counts a compared week outside the eight shown', () => {
    const component = create({ logins: [ login('ada', at(0, 8)), login('ada', at(11, 10)), login('ben', at(11, 10)) ] });

    component.compareDate.set(new Date(2026, 0, 8));

    expect(component.weekEnds()).toHaveLength(9);
    expect(cardOf(component, 'Total Member Visits')).toMatchObject({ change: 1, percent: 100 });
  });

  it('never compares a week with itself', () => {
    const component = create();
    const picked = new Date(2026, 10, 26);

    component.compareDate.set(picked);
    expect(component.compareEnd()).toEqual(picked);

    component.weekDate.set(picked);
    expect(component.weekEnd()).toEqual(picked);
    expect(component.compareEnd()).toEqual(new Date(2026, 10, 19));
  });

  it('follows the member and source filters and data that loads late', () => {
    const component = create();
    fixture.componentRef.setInput('logins', [
      login('ada', at(11, 9)), login('ben', at(11, 9)), login('ada', at(11, 8), 'myplanet'), login('', at(11, 8))
    ]);
    expect(cardOf(component, 'Total Member Visits').current.total).toBe(3);

    fixture.componentRef.setInput('members', [ { userId: 'org.couchdb.user:ada' } ]);
    expect(cardOf(component, 'Total Member Visits').current.total).toBe(2);

    fixture.componentRef.setInput('app', 'myplanet');
    expect(cardOf(component, 'Total Member Visits').current.total).toBe(1);
  });

  it('leaves out counts that are not recorded by source when a source is selected', () => {
    const component = create({
      app: 'myplanet', steps: [ { user: 'ada', time: at(11, 9) } ], logins: [ login('ada', at(11, 9), 'myplanet') ]
    });

    expect(component.countedCards().map(({ label }) => label)).toEqual([
      'Unique Member Visits', 'Total Member Visits', 'Resource Views', 'Course Views'
    ]);
    expect(fixture.nativeElement.textContent).toContain('Not recorded by source');
  });

  it('says which counts have no source when the selected source has no activity', () => {
    create({ app: 'myplanet-lite', voices: [ { user: 'ada', time: at(11, 9) } ] });
    expect(fixture.nativeElement.textContent).toContain('No activity in these weeks');
    expect(fixture.nativeElement.textContent).toContain('aren\'t recorded by source');

    fixture.componentRef.setInput('app', '');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('aren\'t recorded by source');
  });

  it('splits by source only when more than one was used', () => {
    const planetLogin = login('ada', at(11, 9));
    const component = create({ logins: [ planetLogin ] });
    expect(component.sources()).toEqual([]);

    fixture.componentRef.setInput('logins', [ planetLogin, login('ada', at(11, 9), 'myplanet') ]);
    fixture.detectChanges();

    expect(component.sources().map(({ value }) => value)).toEqual([ 'planet', 'myplanet' ]);
    expect(fixture.nativeElement.textContent).toContain('Some members used more than one');
  });

  it('leaves chats out of a child planet report', () => {
    const component = create({ isChildPlanet: true });

    expect(cardOf(component, 'Chat Usage')).toBeUndefined();
    expect(cardOf(component, 'Voices Created (without local teams)')).toBeDefined();
  });

  it('exports every week shown, with a row for each source', () => {
    const component = create({ logins: [ login('ada', at(11, 2)), login('ada', at(11, 9)), login('ada', at(11, 9), 'myplanet') ] });

    component.downloadCSV();

    const { data } = csvService.exportCSV.mock.calls[0][0];
    const visits = data.filter((row: any) => row.Metric === 'Total Member Visits');
    expect(visits.map((row: any) => [ row.Source, row['Net Change'], row['Percent Change'] ])).toEqual([
      [ 'All', 1, 100 ], [ 'Planet', 0, 0 ], [ 'myPlanet', 1, '' ]
    ]);
    expect(Object.keys(visits[0])).toHaveLength(14);
    expect(visits[0][visits[0]['Week']]).toBe(2);
    expect(visits[0][visits[0]['Compared week']]).toBe(1);
  });

  it('exports a source used only in an older week', () => {
    const component = create({ logins: [ login('ada', at(11, 9)), login('ada', at(10, 10), 'myplanet-lite') ] });

    component.downloadCSV();

    const { data } = csvService.exportCSV.mock.calls[0][0];
    const visits = data.filter((row: any) => row.Metric === 'Total Member Visits');
    expect(visits.map((row: any) => row.Source)).toEqual([ 'All', 'Planet', 'myPlanet Lite' ]);
  });
});
