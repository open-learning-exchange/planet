import { vi } from 'vitest';
import { FormBuilder } from '@angular/forms';
import { of, Subject } from 'rxjs';

import { ReportsDetailComponent } from './reports-detail.component';
import { ReportsDetailData } from './reports-detail-data';
import { ReportsService } from '../reports.service';

describe('ReportsDetailComponent exports', () => {

  const createComponent = (activityService: any = {}) => {
    const csvService = { exportCSV: vi.fn() };
    const component = new ReportsDetailComponent(
      activityService as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { start: vi.fn(), stop: vi.fn() } as any,
      csvService as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      new FormBuilder().nonNullable,
      {} as any,
      {} as any,
      'en-US'
    );

    return { component, csvService };
  };

  describe('sortData', () => {

    it('orders the chat exports on their numeric createdDate', () => {
      const { component } = createComponent();
      const chats = [ { createdDate: 3 }, { createdDate: 1 }, { createdDate: 2 } ];

      expect(component.sortData(chats, 'createdDateAsc').map(chat => chat.createdDate)).toEqual([ 1, 2, 3 ]);
      expect(component.sortData(chats, 'createdDateDesc').map(chat => chat.createdDate)).toEqual([ 3, 2, 1 ]);
    });

    it('sorts on a field the older records never stored', () => {
      const { component } = createComponent();
      const chats = [ { aiProvider: 'openai' }, {}, { aiProvider: 'gemini' } ];

      expect(component.sortData(chats, 'aiProviderAsc').map(chat => chat.aiProvider)).toEqual([
        undefined, 'gemini', 'openai'
      ]);
      expect(component.sortData([ { user: 'ada' }, {} ], 'usernameAsc').map(login => login.user)).toEqual([
        undefined, 'ada'
      ]);
    });

    it('keeps ordering dates by their value, not their text', () => {
      const { component } = createComponent();
      const logins = [ { loginTime: new Date(2026, 8, 4).valueOf() }, { loginTime: new Date(2026, 0, 9).valueOf() } ];

      expect(component.sortData(logins, 'loginTimeAsc')[0].loginTime).toBe(new Date(2026, 0, 9).valueOf());
    });

  });

  describe('exportChatData', () => {

    const chatActivities = [ {
      user: 'ada',
      createdDate: new Date(2026, 8, 1).valueOf(),
      aiProvider: 'openai',
      turns: 1
    } ];

    it('exports the gender and age of the member who created each chat', () => {
      const activityService = new ReportsService({} as any, {} as any, {} as any, {} as any, {} as any);
      const { component, csvService } = createComponent(activityService);
      component.users = [ { name: 'ada', gender: 'female', birthDate: new Date(1998, 8, 4) } ];
      component.today = new Date(2026, 8, 4);
      component.chatActivities = { data: chatActivities } as any;

      component.exportChatData({ startDate: new Date(2026, 7, 1), endDate: new Date(2026, 8, 4) }, [], 'createdDateAsc');

      const [ { data } ] = csvService.exportCSV.mock.calls[0];
      expect(data[0]['Gender']).toBe('Female');
      expect(data[0]['Age (years)']).toBe(28);
      expect(data[0]['Chat Responses']).toBe(1);
    });

    it('leaves the demographics blank for a member without a profile', () => {
      const activityService = new ReportsService({} as any, {} as any, {} as any, {} as any, {} as any);
      const { component, csvService } = createComponent(activityService);
      component.users = [];
      component.today = new Date(2026, 8, 4);
      component.chatActivities = { data: chatActivities } as any;

      component.exportChatData({ startDate: new Date(2026, 7, 1), endDate: new Date(2026, 8, 4) }, [], null);

      const [ { data } ] = csvService.exportCSV.mock.calls[0];
      expect(data[0]['Gender']).toBe('');
      expect(data[0]['Age (years)']).toBe('');
    });

  });

});

describe('ReportsDetailComponent chats by planet', () => {
  const dateRange = { startDate: new Date(2026, 0, 1), endDate: new Date(2026, 0, 31) };
  const chats = [ { _id: 'chat', user: 'ada', createdDate: new Date(2026, 0, 15).valueOf() } ];

  const buildComponent = (codeParam: string | null) => {
    const component: any = Object.create(ReportsDetailComponent.prototype);
    component.codeParam = codeParam;
    component.chatLoading = true;
    component.filter = { app: '', members: [], ...dateRange };
    component.chatActivities = new ReportsDetailData('createdDate');
    component.loginActivities = component.voicesActivities = { data: [] };
    component.resourceActivities = component.courseActivities = { total: { data: [] } };
    component.progress = { steps: { data: [] } };
    component.activityService = { getChatHistory: vi.fn(() => of(chats)) };
    component.csvService = { exportSummaryCSV: vi.fn() };
    component.setChatUsage = vi.fn();
    component.comparisonData1 = {};
    component.comparisonData2 = {};
    return component;
  };

  const summaryIsForChild = (component: any) => {
    component.exportSummary(dateRange, [], '');
    return component.csvService.exportSummaryCSV.mock.calls[0].at(-1);
  };

  const comparisonMetrics = (component: any) => {
    component.generateComparisonTable();
    return component.comparisonTableData.map(({ metric }) => metric);
  };

  it('leaves chats out of a child planet report', () => {
    const component = buildComponent('village');

    component.getChatUsage(false);

    expect(component.activityService.getChatHistory).not.toHaveBeenCalled();
    expect(component.chatLoading).toBe(false);
    expect(summaryIsForChild(component)).toBe(true);
    expect(comparisonMetrics(component)).not.toContain('Chat Usage');
    expect(comparisonMetrics(component)).toContain('Voices Created (without local teams)');
  });

  it('counts chats in the local report', () => {
    const component = buildComponent(null);

    component.getChatUsage(true);

    expect(component.chatActivities.data).toEqual(chats);
    expect(summaryIsForChild(component)).toBe(false);
    expect(comparisonMetrics(component)).toEqual(expect.arrayContaining([ 'Chat Usage', 'Voices Created' ]));
  });
});

describe('ReportsDetailComponent users', () => {
  const openReport = (planetCode: string, users: Subject<any[]>) => {
    const component: any = Object.create(ReportsDetailComponent.prototype);
    Object.assign(component, { planetCode, users: [], charts: [], onDestroy$: new Subject<void>() });
    component.activityService = { getUsers: () => users };
    component.dialogsLoadingService = { stop: vi.fn() };
    [
      'getLoginActivities', 'getRatingInfo', 'getDocVisits', 'getPlanetCounts', 'getTeams', 'getChatUsage', 'getVoicesUsage'
    ].forEach(method => component[method] = vi.fn());
    component.initializeData(false);
    return component;
  };

  it('keeps its own users when a report left earlier answers late', () => {
    const [ hillUsers, villageUsers ] = [ new Subject<any[]>(), new Subject<any[]>() ];
    const hill = openReport('hill', hillUsers);
    hill.ngOnDestroy();
    const village = openReport('village', villageUsers);

    villageUsers.next([ { name: 'ada' } ]);
    hillUsers.next([ { name: 'grace' } ]);

    expect(village.users).toEqual([ { name: 'ada' } ]);
    expect(hill.getLoginActivities).not.toHaveBeenCalled();
    expect(hill.dialogsLoadingService.stop).toHaveBeenCalledTimes(1);
  });
});

describe('ReportsDetailComponent time frame defaults', () => {
  const buildComponent = (selectedTimeFilter: string, startDate: Date) => {
    const component = Object.create(ReportsDetailComponent.prototype) as ReportsDetailComponent;
    component.selectedTimeFilter = selectedTimeFilter;
    component.filter = { app: '', members: [], startDate, endDate: new Date(2025, 5, 1) };
    component.minDate = new Date(2018, 6, 1);
    component.timeFilterOptions = [ { value: 'custom', label: 'Custom' } ];
    component.appSources = [];
    component.selectedTeam = 'All';
    return component;
  };

  it('seeds the custom range with the dates already on screen', () => {
    const patchValue = vi.fn();
    const twelveMonthsAgo = new Date(2024, 5, 1);
    const component = buildComponent('12m', twelveMonthsAgo);
    component.dateFilterForm = { patchValue } as any;
    (component as any).activityService = {
      getDateRange: () => ({ startDate: null, endDate: null, showCustomDateFields: true })
    };

    component.onTimeFilterChange('custom');

    expect(patchValue).toHaveBeenCalledWith({ startDate: twelveMonthsAgo, endDate: new Date(2025, 5, 1) });
  });

  it('follows the selected time frame rather than a fixed default', () => {
    const component = buildComponent('12m', new Date(2024, 5, 1));
    const getDateRange = vi.fn(() => ({ startDate: new Date(2024, 0, 2), endDate: new Date(), showCustomDateFields: false }));
    (component as any).activityService = { getDateRange };

    expect((component as any).defaultStartDate()).toEqual(new Date(2024, 0, 2));
    expect(getDateRange).toHaveBeenCalledWith('12m', component.minDate);
  });
});

describe('ReportsDetailComponent filters', () => {
  const buildComponent = () => {
    const component: any = Object.create(ReportsDetailComponent.prototype);
    component.filter = { app: '', members: [], startDate: new Date(0), endDate: new Date() };
    component.selectedTimeFilter = '7d';
    component.timeFilterOptions = [ { value: '7d', label: 'Last 7 Days' } ];
    component.appSources = [];
    component.selectedTeam = 'All';
    component.filterData = vi.fn();
    return component;
  };

  it('filters once when the time filter changes', () => {
    const component = buildComponent();
    const range = { startDate: new Date(2026, 0, 1), endDate: new Date(2026, 0, 8) };
    component.fb = new FormBuilder().nonNullable;
    component.activityService = { getDateRange: () => ({ ...range, showCustomDateFields: false }) };
    component.initDateFilterForm();

    component.onTimeFilterChange('7d');

    expect(component.filterData).toHaveBeenCalledTimes(1);
    expect(component.filter).toMatchObject(range);
  });

  it('ignores the members of a team that is no longer selected', () => {
    const component = buildComponent();
    const members = new Subject();
    component.getTeamMembers = () => members;

    component.onTeamsFilterChange({ _id: 'team', name: 'Team' });
    component.onTeamsFilterChange('All');
    members.next([ { userId: 'ada' } ]);

    expect(component.filter.members).toEqual([]);
  });

  it.each([
    [ 'a local account without a planet code', { _id: 'org.couchdb.user:ada' } ],
    [ 'a synced community user', { _id: 'ada@village', couchId: 'org.couchdb.user:ada', planetCode: 'village' } ]
  ])('counts %s in their team', (_, user) => {
    const component: any = Object.create(ReportsDetailComponent.prototype);
    const activities = { filter: vi.fn() };
    Object.assign(component, {
      planetCode: 'village',
      users: [ user, { _id: 'org.couchdb.user:grace', planetCode: 'village' } ],
      filter: { members: [ { userId: 'org.couchdb.user:ada', userPlanetCode: 'village' } ] },
      loginActivities: activities, chatActivities: activities, voicesActivities: activities,
      ratings: { total: activities }, resourceActivities: { total: activities }, courseActivities: { total: activities },
      progress: { enrollments: activities, completions: activities, steps: activities },
      activityService: { groupUsers: vi.fn() }
    });
    [
      'setLoginActivities', 'setRatingInfo', 'setDocVisits', 'setStepCompletion', 'setUserCounts', 'setChatUsage', 'setVoicesUsage'
    ].forEach(method => component[method] = vi.fn());

    component.filterData();

    expect(component.activityService.groupUsers).toHaveBeenCalledWith([ user ]);
  });
});

describe('ReportsDetailComponent exports', () => {
  let component: any;
  let csvService: { exportCSV: ReturnType<typeof vi.fn> };
  const timestamp = new Date(2026, 0, 15).getTime();
  const dateRange = { startDate: new Date(2026, 0, 1), endDate: new Date(2026, 0, 31) };

  beforeEach(() => {
    csvService = { exportCSV: vi.fn() };
    component = Object.create(ReportsDetailComponent.prototype);
    component.csvService = csvService;
    component.dialogsLoadingService = { stop: vi.fn() };
    component.activityService = { appendUserDemographics: activities => activities, appendAge: activities => activities };
    component.resourceActivities = { total: { data: [] } };
    component.courseActivities = { total: { data: [] } };
    component.progress = { steps: { data: [] } };
  });

  it('exports a localized source and user demographics instead of the raw app value for logins', () => {
    const activityService = new ReportsService({} as any, {} as any, {} as any, {} as any, {} as any);
    component.users = [ { name: 'learner', gender: 'female', birthDate: new Date(1998, 0, 15) } ];
    component.activityService = activityService;
    component.today = new Date(2026, 0, 15);
    component.loginActivities = {
      data: [ { app: 'myplanet-lite', androidId: 'device-1', loginTime: timestamp, user: 'learner' } ]
    };

    component.exportCSV('logins', dateRange, [], '');

    const exportedRow = csvService.exportCSV.mock.calls[0][0].data[0];
    expect(exportedRow.app).toBeUndefined();
    expect(exportedRow[$localize`Source`]).toBe('myPlanet Lite');
    expect(exportedRow[$localize`Gender`]).toBe('Female');
    expect(exportedRow[$localize`Age (years)`]).toBe(28);
  });

  it('exports a localized source and user demographics for resource views', () => {
    const activityService = new ReportsService({} as any, {} as any, {} as any, {} as any, {} as any);
    component.users = [ { name: 'learner', gender: 'female', birthDate: new Date(1998, 0, 15) } ];
    component.activityService = activityService;
    component.today = new Date(2026, 0, 15);
    component.resourceActivities.total.data = [
      { app: 'myplanet-lite', androidId: 'device-1', time: timestamp, user: 'learner' }
    ];

    component.exportCSV('resourceViews', dateRange, [], '');

    const exportedRow = csvService.exportCSV.mock.calls[0][0].data[0];
    expect(exportedRow.app).toBeUndefined();
    expect(exportedRow[$localize`Source`]).toBe('myPlanet Lite');
    expect(exportedRow[$localize`Gender`]).toBe('Female');
    expect(exportedRow[$localize`Age (years)`]).toBe(28);
  });

  it('does not assign an app source to health exports without provenance', () => {
    component.healthComponent = {
      examinations: [ { androidId: 'device-1', date: timestamp, user: 'learner' } ]
    };
    component.activityService = { appendAge: activities => activities };
    component.today = new Date(2026, 0, 31);

    component.exportCSV('health', dateRange, [], '');

    const exportedRow = csvService.exportCSV.mock.calls[0][0].data[0];
    expect(exportedRow.app).toBeUndefined();
    expect(exportedRow[$localize`Source`]).toBeUndefined();
  });
});
