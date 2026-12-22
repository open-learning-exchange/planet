import { demographicsForCsv, formatDemographicsForCsv, weekEndOf } from './reports.utils';

describe('reports utils', () => {

  describe('demographicsForCsv', () => {

    it('localizes the gender and keeps the age under the shared headers', () => {
      expect(demographicsForCsv({ gender: 'FEMALE', age: 28 })).toEqual({ Gender: 'Female', 'Age (years)': 28 });
    });

    it('labels the other option and buckets unrecognized genders', () => {
      expect(demographicsForCsv({ gender: 'other' }).Gender).toBe('Other');
      expect(demographicsForCsv({ gender: 'nonbinary' }).Gender).toBe('Did not specify');
    });

    it('renders both columns blank when the record has no matching profile', () => {
      expect(demographicsForCsv({})).toEqual({ Gender: '', 'Age (years)': '' });
      expect(demographicsForCsv(undefined)).toEqual({ Gender: '', 'Age (years)': '' });
    });

    it('keeps a zero age', () => {
      expect(demographicsForCsv({ age: 0 })['Age (years)']).toBe(0);
    });

  });

  describe('formatDemographicsForCsv', () => {

    it('replaces raw demographic keys with localized headers and values', () => {
      const formatted = formatDemographicsForCsv({ user: 'ada', gender: 'female', source: 'health', age: 28, time: 1 });

      expect(formatted).toEqual({
        user: 'ada',
        Gender: 'Female',
        source: 'health',
        'Age (years)': 28,
        time: 1
      });
      expect(Object.keys(formatted)).toEqual([ 'user', 'Gender', 'source', 'Age (years)', 'time' ]);
    });

    it('adds the columns a record never stored, so the headers taken from the first row are complete', () => {
      const formatted = formatDemographicsForCsv({ user: 'ada', time: 1 });

      expect(formatted).toEqual({ user: 'ada', time: 1, Gender: '', 'Age (years)': '' });
      expect(Object.keys(formatted)).toEqual([ 'user', 'time', 'Gender', 'Age (years)' ]);
    });

  });

  it('finds the last day of the week holding a date', () => {
    expect(weekEndOf(new Date(2026, 11, 10), 4)).toEqual(new Date(2026, 11, 10));
    expect(weekEndOf(new Date(2026, 11, 11), 4)).toEqual(new Date(2026, 11, 17));
    expect(weekEndOf(new Date(2026, 11, 11), 0)).toEqual(new Date(2026, 11, 13));
  });

});
