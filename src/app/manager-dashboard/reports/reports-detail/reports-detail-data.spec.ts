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
});
