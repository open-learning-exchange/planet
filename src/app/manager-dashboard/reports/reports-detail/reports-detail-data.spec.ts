import { ReportsDetailData } from './reports-detail-data';

describe('ReportsDetailData', () => {
  it('applies the current filter to data that loads after it', () => {
    const activities = new ReportsDetailData('time');
    const view = (user: string, month: number) => ({ user, time: new Date(2026, month, 10).getTime() });
    activities.filter({ app: '', members: [], startDate: new Date(2026, 5, 1), endDate: new Date(2026, 5, 30) });

    activities.data = [ view('ada', 0), view('ben', 5) ];

    expect(activities.data).toHaveLength(2);
    expect(activities.filteredData).toEqual([ view('ben', 5) ]);
  });

  it('returns every source in a date range for the members given, whatever the filter', () => {
    const activities = new ReportsDetailData('createdDate');
    const chat = (user: string, month: number, app: string) => ({ user, app, createdDate: new Date(2026, month, 10).getTime() });
    const range = { startDate: new Date(2026, 5, 1), endDate: new Date(2026, 5, 30) };
    activities.data = [ chat('ada', 5, 'planet'), chat('ben', 5, 'myplanet'), chat('ada', 0, 'planet') ];
    activities.filter({ app: 'planet', members: [], startDate: new Date(2026, 0, 1), endDate: new Date(2026, 0, 31) });

    expect(activities.inRange(range)).toHaveLength(2);
    expect(activities.inRange(range, [ { userId: 'org.couchdb.user:ben' } ])).toEqual([ chat('ben', 5, 'myplanet') ]);
  });
});
