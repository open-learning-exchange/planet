import { isVitalOutOfRange } from './health.utils';

describe('isVitalOutOfRange', () => {

  it.each([
    [ 'temperature', 35 ], [ 'temperature', 37.9 ], [ 'temperature', '36' ],
    [ 'pulse', 60 ], [ 'pulse', 100 ],
    [ 'bp', '139/89' ], [ 'bp', '90/60' ], [ 'bp', '120/80' ], [ 'bp', ' 110 / 70 ' ]
  ])('keeps an adult\'s %s %s in the normal range', (vital, value) => {
    expect(isVitalOutOfRange(vital, value, 30)).toBe(false);
  });

  it.each([
    [ 'temperature', 34.9 ], [ 'temperature', 38 ], [ 'temperature', '39' ],
    [ 'pulse', 59 ], [ 'pulse', 101 ],
    [ 'bp', '140/80' ], [ 'bp', '120/90' ], [ 'bp', '89/70' ], [ 'bp', '110/59' ]
  ])('flags an adult\'s %s %s as out of range', (vital, value) => {
    expect(isVitalOutOfRange(vital, value, 30)).toBe(true);
  });

  it.each([
    [ 'temperature', null ], [ 'pulse', undefined ], [ 'bp', '' ],
    [ 'bp', '120-80' ], [ 'pulse', 'fast' ],
    [ 'height', 300 ], [ 'weight', 1 ], [ 'vision', '20/200' ], [ 'hearing', 'poor' ]
  ])('does not flag %s %s, which has no normal range to check', (vital, value) => {
    expect(isVitalOutOfRange(vital, value, 30)).toBe(false);
  });

  it.each([
    [ 'pulse', 110, 7 ], [ 'bp', '85/55', 7 ], [ 'pulse', 110, 17 ], [ 'pulse', 110, null ], [ 'bp', '85/55', undefined ]
  ])('only checks %s %s against adult ranges for adults (age %s)', (vital, value, age) => {
    expect(isVitalOutOfRange(vital, value, age)).toBe(false);
  });

  it('flags a child\'s temperature, which has the same normal range as an adult\'s', () => {
    expect(isVitalOutOfRange('temperature', 39, 7)).toBe(true);
  });

});
