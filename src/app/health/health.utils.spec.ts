import { isVitalOutOfRange } from './health.utils';

describe('isVitalOutOfRange', () => {

  it.each([
    [ 'temperature', 36.1 ], [ 'temperature', 37.2 ], [ 'temperature', '36.8' ],
    [ 'pulse', 60 ], [ 'pulse', 100 ],
    [ 'bp', '119/79' ], [ 'bp', '90/60' ], [ 'bp', ' 110 / 70 ' ]
  ])('keeps %s %s in the normal range', (vital, value) => {
    expect(isVitalOutOfRange(vital, value)).toBe(false);
  });

  it.each([
    [ 'temperature', 36 ], [ 'temperature', 37.3 ], [ 'temperature', '39' ],
    [ 'pulse', 59 ], [ 'pulse', 101 ],
    [ 'bp', '120/70' ], [ 'bp', '110/80' ], [ 'bp', '89/70' ], [ 'bp', '110/59' ]
  ])('flags %s %s as out of range', (vital, value) => {
    expect(isVitalOutOfRange(vital, value)).toBe(true);
  });

  it.each([
    [ 'temperature', null ], [ 'pulse', undefined ], [ 'bp', '' ],
    [ 'bp', '120-80' ], [ 'pulse', 'fast' ],
    [ 'height', 300 ], [ 'weight', 1 ], [ 'vision', '20/200' ], [ 'hearing', 'poor' ]
  ])('does not flag %s %s, which has no normal range to check', (vital, value) => {
    expect(isVitalOutOfRange(vital, value)).toBe(false);
  });

});
