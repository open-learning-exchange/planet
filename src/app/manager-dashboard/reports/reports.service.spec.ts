import { of } from 'rxjs';
import { vi } from 'vitest';

import { ReportsService } from './reports.service';
import { demographicsForCsv } from './reports.utils';

describe('ReportsService', () => {
  let service: ReportsService;

  const time = new Date(2026, 8, 4);

  beforeEach(() => {
    service = new ReportsService({} as any, {} as any, {} as any, {} as any, {} as any);
  });

  it('leaves deleted voices out of the voices created', () => {
    const couchService = { findAll: vi.fn(() => of([ { _id: 'kept' }, { _id: 'placeholder', deletedDate: 1 } ])) };
    service = new ReportsService(couchService as any, {} as any, {} as any, {} as any, {} as any);
    const voices = vi.fn();

    service.getVoicesCreated('village').subscribe(voices);

    expect(voices).toHaveBeenCalledWith([ { _id: 'kept' } ]);
  });

  it('asks only for the voices created on the planet being viewed', () => {
    const couchService = { findAll: vi.fn(() => of([])) };
    service = new ReportsService(couchService as any, {} as any, {} as any, {} as any, {} as any);

    service.getVoicesCreated('village').subscribe();

    expect(couchService.findAll).toHaveBeenCalledWith('news', expect.objectContaining({ selector: { createdOn: 'village' } }));
  });

  it('builds the course progress from one load of the course titles and steps', () => {
    const views = {
      enrollment: [ { key: { userId: 'ana', courseId: 'c1' }, value: { min: 1 } } ],
      completion: [
        { key: { userId: 'ana', courseId: 'c1' }, value: { count: 2, max: 5 } },
        { key: { userId: 'ben', courseId: 'c1' }, value: { count: 1, max: 6 } }
      ],
      steps: [
        { key: { userId: 'ana', courseId: 'c1', stepNum: 1 }, value: { max: 4 } },
        { key: { userId: 'ana', courseId: 'gone', stepNum: 1 }, value: { max: 3 } }
      ]
    };
    const couchService = {
      get: vi.fn((url: string) => of({ rows: views[url.match(/_view\/(\w+)/)[1]] })),
      findAll: vi.fn(() => of([ { _id: 'c1', courseTitle: 'Math', steps: [ { exam: {} }, {} ] } ]))
    };
    service = new ReportsService(couchService as any, {} as any, {} as any, {} as any, {} as any);
    const report = vi.fn();

    service.courseProgressReport().subscribe(report);

    expect(report).toHaveBeenCalledWith({
      courses: [ { _id: 'c1', steps: 2, exams: 1 } ],
      enrollments: [ { userId: 'ana', courseId: 'c1', time: 1 } ],
      completions: [ { userId: 'ana', courseId: 'c1', time: 5, stepCount: 2 } ],
      steps: [
        { userId: 'ana', courseId: 'c1', stepNum: 1, time: 4, title: 'Math' },
        { userId: 'ana', courseId: 'gone', stepNum: 1, time: 3, title: '' }
      ]
    });
    expect(couchService.findAll).toHaveBeenCalledTimes(1);
    expect(couchService.findAll).toHaveBeenCalledWith('courses', expect.objectContaining({ fields: [ '_id', 'courseTitle', 'steps' ] }));
  });

  it.each([
    [ 'one planet', { planetCode: 'local', tillDate: 5 }, { createdOn: 'local', time: { $gt: 5 } } ],
    [ 'every planet on a hub', { domain: 'hub.test' }, { _id: { $gt: null } } ]
  ])('loads only the fields shown from the admin activities of %s', (_planets, params: any, selector) => {
    const couchService = { findAll: vi.fn(() => of([])) };
    service = new ReportsService(couchService as any, {} as any, {} as any, {} as any, {} as any);

    service.getAdminActivities(params).subscribe();

    expect(couchService.findAll).toHaveBeenCalledWith(
      'admin_activities',
      expect.objectContaining({ selector, fields: [ 'parentCode', 'createdOn', 'type', 'time' ] }),
      { domain: params.domain }
    );
  });

  describe('getUsers', () => {
    const names = (planetCode: string, local: boolean, { all = [], child = [] }: { all?: any[], child?: any[] }) => {
      const result = vi.fn();
      new ReportsService(
        { findAll: () => of(child) } as any, { getAllUsers: () => of(all) } as any, {} as any,
        { configuration: { adminName: 'admin@nation' } } as any, {} as any
      ).getUsers(planetCode, local).subscribe(users => result(users.map(({ name }) => name)));
      return result.mock.lastCall[0];
    };

    it('leaves the admin accounts of communities out of a Nation report', () => {
      const all = [
        { name: 'ada', planetCode: 'nation' },
        { name: 'admin', planetCode: 'nation' },
        { name: 'satellite' },
        { name: 'admin@village', planetCode: 'village', requestId: 'request' }
      ];

      expect(names('nation', true, { all })).toEqual([ 'ada' ]);
    });

    it('counts local accounts saved without a planet code', () => {
      expect(names('nation', true, { all: [ { name: 'old' } ] })).toEqual([ 'old' ]);
    });

    it('takes the members of a community from the users it sent up', () => {
      expect(names('village', false, { child: [ { name: 'grace', planetCode: 'village' } ] })).toEqual([ 'grace' ]);
    });

  });

  it('starts all time from a real date when nobody has logged in', () => {
    expect(service.minTime([], 'loginTime')).toBe(0);
    expect(service.minTime([ { loginTime: 5 }, { loginTime: 3 } ], 'loginTime')).toBe(3);
  });

  it('keeps only the activities of the users it is given', () => {
    const activities = [ { user: 'ada' }, { user: 'admin@village' } ];
    service = new ReportsService({ findAll: () => of(activities) } as any, {} as any, {} as any, {} as any, {} as any);
    const result = vi.fn();

    service.getAllActivities('login_activities', { planetCode: 'nation', users: [ { name: 'ada' } ] }).subscribe(result);

    expect(result).toHaveBeenCalledWith([ { user: 'ada' } ]);
  });

  describe('appendGender', () => {

    it('takes the gender from the user profile so charts group on the raw values', () => {
      const users = [ { name: 'ada', gender: 'female' } ];

      expect(service.appendGender([ { user: 'ada', gender: 'Female' } ], users)).toEqual([ { user: 'ada', gender: 'female' } ]);
    });

    it('finds users loaded from a child planet', () => {
      const users = [ { name: 'grace', gender: 'male', planetCode: 'child' } ];

      expect(service.appendGender([ { user: 'grace' } ], users)).toEqual([ { user: 'grace', gender: 'male' } ]);
    });

    it('preserves the first matching profile when names are duplicated', () => {
      const users = [ { name: 'ada', gender: 'female' }, { name: 'ada', gender: 'male' } ];

      expect(service.appendGender([ { user: 'ada' } ], users)).toEqual([ { user: 'ada', gender: 'female' } ]);
    });

    it('leaves the gender unset for records with no matching user', () => {
      const users = [ { name: 'ada', gender: 'female' }, { birthDate: new Date(1998, 8, 4) } ];

      expect(service.appendGender([ { user: 'nobody' }, { profileId: 'abc' } ], users)).toEqual([
        { user: 'nobody', gender: undefined },
        { profileId: 'abc', gender: undefined }
      ]);
    });

  });

  describe('appendAge', () => {

    it('counts the age from the birth date on the user profile', () => {
      const users = [ { name: 'ada', birthDate: new Date(1998, 8, 4) } ];

      expect(service.appendAge([ { user: 'ada', time: 1 } ], time, users)).toEqual([ { user: 'ada', time: 1, age: 28 } ]);
    });

    it('keeps the age health examinations store for their anonymous profiles', () => {
      expect(service.appendAge([ { profileId: 'abc', age: 42 } ], time, [])).toEqual([ { profileId: 'abc', age: 42 } ]);
    });

    it('uses the stored age when the user profile has no birth date', () => {
      const users = [ { name: 'ada', birthYear: 1998, age: 28 } ];

      expect(service.appendAge([ { user: 'ada' } ], time, users)).toEqual([ { user: 'ada', age: 28 } ]);
    });

    it('leaves the age blank when the user or their birth date is unknown', () => {
      const users = [ { name: 'ada' } ];

      expect(service.appendAge([ { user: 'ada' }, { user: 'nobody' } ], time, users)).toEqual([
        { user: 'ada', age: '' },
        { user: 'nobody', age: '' }
      ]);
    });

  });

  describe('appendUserDemographics', () => {

    it('adds the age and the gender of the user who created the activity', () => {
      const users = [ { name: 'ada', gender: 'female', birthDate: new Date(1998, 8, 4) } ];

      expect(service.appendUserDemographics([ { user: 'ada', time: 1 } ], time, users)).toEqual([
        { user: 'ada', time: 1, age: 28, gender: 'female' }
      ]);
    });

    it('keeps the gender raw so an unmatched profile exports a blank cell', () => {
      const users = [ { name: 'ada', gender: 'female' } ];

      const [ unmatched ] = service.appendUserDemographics([ { user: 'nobody' } ], time, users);

      expect(unmatched.gender).toBeUndefined();
      expect(demographicsForCsv(unmatched).Gender).toBe('');
    });

  });

  describe('demographicsFor', () => {

    it('reads one record at a time without copying it', () => {
      const users = [ { name: 'ada', gender: 'female', birthDate: new Date(1998, 8, 4) } ];

      const demographics = service.demographicsFor(time, users);

      expect(demographics({ user: 'ada', conversations: [ 'unrelated' ] })).toEqual({ age: 28, gender: 'female' });
    });

  });

  describe('groupLoginActivities', () => {

    it('normalizes the gender when the activities are grouped for the charts', () => {
      const users = [ { name: 'ada', gender: ' Female ' } ];
      const loginTime = new Date(2025, 0, 10).valueOf();

      const { byMonth } = service.groupLoginActivities([ { user: 'ada', loginTime }, { user: 'nobody', loginTime } ], users);

      expect(byMonth.map(({ gender }) => gender)).toEqual([ 'female', 'didNotSpecify' ]);
    });

  });

  describe('groupUsers', () => {

    it('counts genders on the raw user docs', () => {
      const grouped = service.groupUsers([ { gender: 'male' }, { gender: 'female' }, { gender: 'other' }, {}, { gender: ' ' } ]);

      expect(grouped.count).toBe(5);
      expect(grouped.byGender).toEqual({ male: 1, female: 1, other: 1, didNotSpecify: 2 });
    });

    it('keeps the totals numeric for genders the chart has no bucket for', () => {
      const grouped = service.groupUsers([ { gender: 'nonbinary' }, { gender: 'Male' }, { gender: ' female ' }, { gender: 1 } ]);

      expect(grouped.byGender).toEqual({ male: 1, female: 1, other: 0, didNotSpecify: 2 });
    });

    it('groups users by their gender and join month', () => {
      const january = new Date(2025, 0, 1).valueOf();
      const february = new Date(2025, 1, 1).valueOf();
      const result = service.groupUsers([
        { gender: 'male', joinDate: new Date(2025, 0, 10).valueOf() },
        { gender: ' Female ', joinDate: new Date(2025, 0, 20).valueOf() },
        { gender: 'other', joinDate: new Date(2025, 1, 5).valueOf() }
      ]);

      expect(result.count).toBe(3);
      expect(result.byGender).toEqual({ male: 1, female: 1, other: 1, didNotSpecify: 0 });
      expect(result.byMonth.map(({ date, gender, count }) => ({ date, gender, count }))).toEqual([
        { date: january, gender: 'male', count: 1 },
        { date: january, gender: 'female', count: 1 },
        { date: february, gender: 'other', count: 1 }
      ]);
      expect(result.byMonth.every(({ date }) => !Number.isNaN(date))).toBe(true);
    });

  });

});

describe('ReportsService.getDateRange', () => {
  const service = Object.create(ReportsService.prototype) as ReportsService;
  const minDate = new Date(2018, 6, 1);

  const atTime = (date: Date) => {
    vi.useFakeTimers();
    vi.setSystemTime(date);
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('clamps a month end start date to the last day of the target month', () => {
    atTime(new Date(2025, 4, 31, 14, 30));

    // Unclamped, subtracting three months from May 31 overflows Feb 31 into Mar 3.
    expect(service.getDateRange('3m', minDate).startDate).toEqual(new Date(2025, 1, 28));
  });

  it('clamps a leap day start date when going back a year', () => {
    atTime(new Date(2024, 1, 29, 9, 15));

    expect(service.getDateRange('12m', minDate).startDate).toEqual(new Date(2023, 1, 28));
  });

  it('does not let the start date calculation move the end of the range', () => {
    atTime(new Date(2025, 4, 31, 14, 30));

    expect(service.getDateRange('3m', minDate).endDate).toEqual(new Date(2025, 4, 31, 14, 30));
  });

  it('leaves the day and hour ranges rolling', () => {
    atTime(new Date(2025, 4, 31, 14, 30));

    expect(service.getDateRange('7d', minDate).startDate).toEqual(new Date(2025, 4, 24, 14, 30));
    expect(service.getDateRange('24h', minDate).startDate).toEqual(new Date(2025, 4, 30, 14, 30));
  });
});
