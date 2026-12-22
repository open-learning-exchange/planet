import { AppSourceFilter, appSourceOf, appSources, isFromAppSource } from '@shared/android/app-source';
import type { CsvService } from '@shared/export/csv.service';
import { getGenderLabel } from '@shared/demographics/gender.constants';

import { millisecondsToDay } from '../../meetups/meetups.constants';
import { ActivityDateField } from './reports.constants';

export const attachNamesToPlanets = (planetDocs: any[]) => {
  const names = planetDocs.filter(doc => doc.docType === 'parentName');
  return planetDocs.map(doc => ({ doc, nameDoc: names.find((name: any) => name.planetId === doc._id) }));
};

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);

export const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

export const subtractMonthsClamped = (date: Date, months: number) => {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() - months);
  const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDayOfMonth));
  return result;
};

export const codeToPlanetName = (code: string, configuration: any, childPlanets: any[]) => {
  const planet = childPlanets.find((childPlanet: any) => childPlanet.doc.code === code);
  return planet ? (planet.nameDoc && planet.nameDoc.name) || planet.doc.name : configuration.name;
};

export const sortPlanet = ((a, b) => {
  const planetName = doc => doc.nameDoc ? doc.nameDoc.name : doc.doc.name;
  return planetName(a).localeCompare(planetName(b));
});

export const arrangePlanetsIntoHubs = (planets: any[], hubs: any[]) => ({
  hubs: hubs.map(hub => ({
    ...hub,
    children: hub.spokes.map(code => planets.find(planet => planet.doc.code === code)).filter(child => child).sort(sortPlanet),
    hubPlanetDoc: (planets.find(planet => planet.doc._id === hub.planetId) || {}).doc
  })),
  sandboxPlanets: planets.filter(
    planet => hubs.find(hub => hub.spokes.indexOf(planet.doc.code) > -1 || planet.doc._id === hub.planetId) === undefined
  )
});

const itemInDateRange = (item, dateField, startDate, endDate) => {
  if (!startDate || !endDate || startDate > endDate) {
    return false;
  }
  return item[dateField] >= startDate.getTime() && item[dateField] <= endDate.getTime();
};

export const filterByDate = (array, dateField, { startDate, endDate, isEndInclusive = true, additionalFilterFunction = (i?) => true }) => {
  if (!startDate || !endDate || new Date(startDate).getTime() > new Date(endDate).getTime()) {
    return [];
  }

  const endTime = isEndInclusive ? endOfDay(new Date(endDate)) : endDate;
  return array.filter(item => additionalFilterFunction(item) && itemInDateRange(item, dateField, startDate, endTime));
};

export const isSelectedMember = (item, members) => members.length === 0 ||
  members.some(member => (member.userId === item.userId || member.userId.split(':')[1] === item.user));

export const filterByMember = (array, members = []) => array.filter(item => isSelectedMember(item, members));

export const getDomainParams = (configuration, isHub) => isHub ?
  { planetCode: configuration.parentCode, domain: configuration.parentDomain } :
  { planetCode: undefined, domain: undefined };

export const setMonths = (dateRange) => {
  // Added this in as a minimum for reporting to ignore incorrect data, should be deleted after resolved
  const planetLaunchDate = new Date(2018, 6, 1).valueOf();
  const startDate = new Date(dateRange.startDate);
  const endDate = new Date(dateRange.endDate);
  const startMonth = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  const endMonth = new Date(endDate.getFullYear(), endDate.getMonth(), 1);
  const months = [];
  let currentMonth = new Date(startMonth);

  while (currentMonth <= endMonth) {
    const monthValue = currentMonth.valueOf();
    if (monthValue > planetLaunchDate) {
      months.push(monthValue);
    }
    currentMonth = new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1);
  }
  return months;
};

export const activityParams = (planetCode): { planetCode, filterAdmin? } => ({ planetCode, filterAdmin: true });

export const areNoChildren = (record: ({ children: any[] } & any)[]) => record.every(element => element.children.length === 0);

export const reportsDetailParams = (type) => ({
  courseActivities: { db: 'course_activities', views: 'totalCourseViews', record: 'courses', chartName: 'courseViewChart' },
  resourceActivities: { db: 'resource_activities', views: 'totalResourceViews', record: 'resources', chartName: 'resourceViewChart' },
})[type];

export const monthDataLabels = (date, locale = 'en-US') => new Date(date).toLocaleDateString(locale, { month: 'short', year: 'numeric' });

export const weekDataLabels = (date, locale?: string) =>
  new Date(date).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' });

export const fullLabel = (date, locale = 'en-US') => new Date(date).toLocaleString(
  locale,
  { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true, timeZoneName: 'short' }
);

export const demographicsForCsv = (data: any) => ({
  [$localize`Gender`]: getGenderLabel(data?.gender, { fallback: '' }),
  [$localize`Age (years)`]: data?.age ?? ''
});

export const formatDemographicsForCsv = (data: any) => {
  const demographics = demographicsForCsv(data);
  const [ genderColumn, ageColumn ] = Object.keys(demographics);
  return Object.fromEntries([
    ...Object.entries(data).map(([ key, value ]) => {
      if (key === 'gender') {
        return [ genderColumn, demographics[genderColumn] ];
      }
      return key === 'age' ? [ ageColumn, demographics[ageColumn] ] : [ key, value ];
    }),
    ...('gender' in data ? [] : [ [ genderColumn, demographics[genderColumn] ] ]),
    ...('age' in data ? [] : [ [ ageColumn, demographics[ageColumn] ] ])
  ]);
};

export const xyChartData = (data, unique) => data.map((visit: any) => ({
  x: monthDataLabels(visit.date),
  y: unique ? visit.unique.length : visit.count || 0
}));

export const datasetObject = (label, data, backgroundColor) => ({ label, data, backgroundColor });

export const titleOfChartName = (chartName: string, isChildPlanet: boolean) => {
  const chartNames = {
    resourceViewChart: $localize`Resource Views by Month`,
    courseViewChart: $localize`Course Views by Month`,
    visitChart: $localize`Total Member Visits by Month`,
    uniqueVisitChart: $localize`Unique Member Visits by Month`,
    stepCompletedChart: $localize`Steps Completed by Month`,
    chatUsageChart: $localize`Chats Created by Month`,
    voicesCreatedChart: isChildPlanet ?
      $localize`Voices Created by Month (without local teams)` :
      $localize`Voices Created by Month`,
  };
  return chartNames[chartName];
};

export const voicesCreatedLabel = (isChildPlanet: boolean) => isChildPlanet ?
  $localize`Voices Created (without local teams)` :
  $localize`Voices Created`;

export const generateWeeksArray = (dateRange: { startDate: Date, endDate: Date }, startWeekOffset = 1) => {
  const { startDate, endDate } = { startDate: new Date(dateRange.startDate), endDate: new Date(dateRange.endDate) };
  let weekStart = startDate.setDate(startDate.getDate() - ((startDate.getDay() + startWeekOffset) % 7));
  const weeks: number[] = [];
  while (weekStart < endDate.getTime()) {
    weeks.push(weekStart);
    weekStart = weekStart + (millisecondsToDay * 7);
  }
  return weeks;
};

export const sortingOptionsMap = {
  logins: [
    { name: $localize`Login Time Ascending`, value: 'loginTimeAsc' },
    { name: $localize`Login Time Descending`, value: 'loginTimeDesc' },
    { name: $localize`Logout Time Ascending`, value: 'logoutTimeAsc' },
    { name: $localize`Logout Time Descending`, value: 'logoutTimeDesc' },
    { name: $localize`User Ascending`, value: 'userAsc' },
    { name: $localize`User Descending`, value: 'userDesc' },
  ],
  resourceViews: [
    { name: $localize`Username Ascending`, value: 'userAsc' },
    { name: $localize`Username Descending`, value: 'userDesc' },
    { name: $localize`Time Ascending`, value: 'timeAsc' },
    { name: $localize`Time Descending`, value: 'timeDesc' },
    { name: $localize`Title Ascending`, value: 'titleAsc' },
    { name: $localize`Title Descending`, value: 'titleDesc' },
  ],
  courseViews: [
    { name: $localize`Username Ascending`, value: 'userAsc' },
    { name: $localize`Username Descending`, value: 'userDesc' },
    { name: $localize`Time Ascending`, value: 'timeAsc' },
    { name: $localize`Time Descending`, value: 'timeDesc' },
    { name: $localize`Title Ascending`, value: 'titleAsc' },
    { name: $localize`Title Descending`, value: 'titleDesc' },
  ],
  stepCompletions: [
    { name: $localize`Username Ascending`, value: 'userAsc' },
    { name: $localize`Username Descending`, value: 'userDesc' },
    { name: $localize`Time Ascending`, value: 'timeAsc' },
    { name: $localize`Time Descending`, value: 'timeDesc' },
    { name: $localize`Title Ascending`, value: 'titleAsc' },
    { name: $localize`Title Descending`, value: 'titleDesc' },
  ],
  summary: [
    { name: $localize`Month/Year Ascending`, value: 'monthYearAsc' },
    { name: $localize`Month/Year Descending`, value: 'monthYearDesc' },
  ],
  chat: [
    { name: $localize`User (A-Z)`, value: 'userAsc' },
    { name: $localize`User (Z-A)`, value: 'userDesc' },
    { name: $localize`Date (Oldest first)`, value: 'createdDateAsc' },
    { name: $localize`Date (Newest first)`, value: 'createdDateDesc' },
    { name: $localize`AI Provider (A-Z)`, value: 'aiProviderAsc' },
    { name: $localize`AI Provider (Z-A)`, value: 'aiProviderDesc' }
  ]
};

export const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

// The last day of the week holding the date, for weeks that end on the given weekday (0 is Sunday)
export const weekEndOf = (date: Date, weekday: number) => addDays(date, (weekday - date.getDay() + 7) % 7);

export interface WeekCount {
  endDate: Date;
  total: number;
  bySource: Record<string, number>;
}

export const weeklyCounts = (
  rows: any[],
  dateField: ActivityDateField,
  weekEnds: Date[],
  { app, members }: { app: AppSourceFilter, members: any[] },
  count = (weekRows: any[]) => weekRows.length
): WeekCount[] => {
  const selected = rows.filter(row => isFromAppSource(row, app) && isSelectedMember(row, members));
  return weekEnds.map(endDate => {
    const weekRows = filterByDate(selected, dateField, { startDate: addDays(endDate, -6), endDate });
    return {
      endDate,
      total: count(weekRows),
      bySource: Object.fromEntries(appSources.map(({ value }) => [ value, count(weekRows.filter(row => appSourceOf(row) === value)) ]))
    };
  });
};
