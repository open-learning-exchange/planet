import { TestBed } from '@angular/core/testing';
import { MAT_DATE_LOCALE } from '@angular/material/core';

import { CustomDateAdapter, firstDayOfWeek } from './material.module';

describe('CustomDateAdapter', () => {
  const createAdapter = (locale: string) => {
    TestBed.configureTestingModule({ providers: [ CustomDateAdapter, { provide: MAT_DATE_LOCALE, useValue: locale } ] });
    return TestBed.inject(CustomDateAdapter);
  };

  it('reads a typed year-first date as local midnight on that day', () => {
    expect(createAdapter('en-US').parse('2026-12-03', null)).toEqual(new Date(2026, 11, 3));
  });

  it('starts the week on the day each build uses', () => {
    expect([ 'en-US', 'es', 'ne', 'fr', 'ar', 'so' ].map(firstDayOfWeek)).toEqual([ 0, 0, 0, 1, 6, 6 ]);
    expect(createAdapter('so').getFirstDayOfWeek()).toBe(6);
  });
});
