import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { map } from 'rxjs/operators';
import { MatDialog } from '@angular/material/dialog';

import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { dedupeShelfReduce, ageFromUser } from '@shared/utils';
import { DialogsViewComponent } from '@shared/dialogs/dialogs-view.component';
import { StateService } from '@shared/state.service';
import { createGenderCounts, normalizeGender } from '@shared/demographics/gender.constants';

import { environment } from '../../../environments/environment';
import { UsersService } from '../../users/users.service';
import { startOfDay, subtractMonthsClamped } from './reports.utils';

interface ActivityRequestObject {
  planetCode?: string;
  tillDate?: number;
  users?: any[];
}

@Injectable({
  providedIn: 'root'
})
export class ReportsService {

  private readonly chatUsageUrl = `${environment.gatewayAddress}/chat/usage`;
  readonly standardTimeFilters = [
    { value: '24h', label: $localize`Last 24 Hours` },
    { value: '7d', label: $localize`Last 7 Days` },
    { value: '1m', label: $localize`Last Month` },
    { value: '3m', label: $localize`Last 3 Months` },
    { value: '6m', label: $localize`Last 6 Months` },
    { value: '12m', label: $localize`Last 12 Months` },
    { value: 'all', label: $localize`All Time` },
    { value: 'custom', label: $localize`Custom` },
  ];

  constructor(
    private couchService: CouchService,
    private usersService: UsersService,
    private dialog: MatDialog,
    private stateService: StateService,
    private httpClient: HttpClient
  ) {}

  groupBy(array, fields, { sumField = '', maxField = '', uniqueField = '', includeDocs = false } = {}) {
    return array.reduce((group, item) => {
      const currentValue = group.find((groupItem) => fields.every(field => groupItem[field] === item[field]));
      const sumValue = sumField ? (item[sumField] || 0) : 0;
      if (currentValue) {
        currentValue.count = currentValue.count + 1;
        currentValue.sum = currentValue.sum + sumValue;
        currentValue.max = maxField ?
          (currentValue.max[maxField] < item[maxField] ? item : currentValue.max) :
          {};
        currentValue.unique = uniqueField ? currentValue.unique.concat([ item[uniqueField] ]).reduce(dedupeShelfReduce, []) : [];
        currentValue.docs = includeDocs ? [ ...currentValue.docs, item ] : currentValue.docs;
      } else {
        const newEntry = fields.reduce((newObj, field) => {
          newObj[field] = item[field];
          return newObj;
        }, {});
        group.push({ ...newEntry, count: 1, sum: sumValue, max: item, unique: [ item[uniqueField] ], docs: [ item ] });
      }
      return group;
    }, []);
  }

  groupByMonth(array, dateField, uniqueField = '') {
    return this.groupBy(
      array.map(item => {
        const fullDate = new Date(item[dateField]);
        return {
          ...item,
          gender: normalizeGender(item.gender),
          date: new Date(fullDate.getFullYear(), fullDate.getMonth(), 1).valueOf()
        };
      }),
      [ 'date', 'gender' ],
      { uniqueField }
    );
  }

  selector(planetCode: string, { field = 'createdOn', tillDate, dateField = 'time' }: any = { field: 'createdOn' }) {
    return planetCode ?
      findDocuments({
        ...{ [field]: planetCode },
        ...this.timeFilter(dateField, tillDate)
      }) :
      undefined;
  }

  getUsers(planetCode: string, local: boolean) {
    const adminName = this.stateService.configuration.adminName.split('@')[0];
    const obs = local ?
      this.usersService.getAllUsers() :
      this.couchService.findAll('child_users', this.selector(planetCode, { field: 'planetCode' }));
    // On a Nation, _users also holds the admin accounts of its communities, under their own planetCode.
    // Older local accounts have no planetCode
    return obs.pipe(map((users: any[]) => users.filter(
      user => user.name !== 'satellite' && user.name !== adminName && (user.planetCode || planetCode) === planetCode
    )));
  }

  groupUsers(users: any[]) {
    return ({
      count: users.length,
      byGender: users.reduce((usersByGender: any, user: any) => {
        usersByGender[normalizeGender(user.gender)] += 1;
        return usersByGender;
      }, createGenderCounts()),
      byMonth: this.groupByMonth(users, 'joinDate')
    });
  }

  getActivities(db: 'login_activities' | 'resource_activities', view: 'byPlanet' | 'byPlanetRecent' | 'grouped' = 'byPlanet', domain?) {
    return this.couchService.get(`${db}/_design/${db}/_view/${view}?group=true`, { domain });
  }

  getAllActivities(
    db: 'login_activities' | 'resource_activities' | 'course_activities',
    { planetCode, tillDate, users }: ActivityRequestObject = {}
  ) {
    const dateField = db === 'login_activities' ? 'loginTime' : 'time';
    return this.couchService.findAll(db, this.selector(planetCode, { tillDate, dateField }))
      .pipe(map((activities: any) => this.filterByUsers(activities, users)));
  }

  groupLoginActivities(loginActivities, users: any[]) {
    return ({
      byUser: this.groupBy(loginActivities, [ 'parentCode', 'createdOn', 'user' ], { maxField: 'loginTime' })
        .filter(loginActivity => loginActivity.user !== '' && loginActivity.user !== undefined).sort((a, b) => b.count - a.count),
      byMonth: this.groupByMonth(this.appendGender(loginActivities, users), 'loginTime', 'user')
    });
  }

  getRatingInfo({ planetCode, tillDate, users }: ActivityRequestObject = {}) {
    return this.couchService.findAll('ratings', this.selector(planetCode, { tillDate, dateField: 'time' })).pipe(
      map((ratings: any) => this.filterByUsers(ratings, users)));
  }

  groupRatings(ratings) {
    return this.groupBy(ratings, [ 'parentCode', 'createdOn', 'type', 'item', 'title' ], { sumField: 'rate' })
      .filter(rating => rating.title !== '' && rating.title !== undefined)
      .sort((a: any, b: any) => (b.sum / b.count) - (a.sum / a.count)).map((r: any) =>
        ({ ...r, value: Math.round(10 * r.sum / r.count) / 10 }));
  }

  groupDocVisits(activites, type: 'resourceId' | 'courseId', users: any[]) {
    return ({
      byDoc: this.groupBy(activites, [ 'parentCode', 'createdOn', type ], { maxField: 'time' })
        .filter(activity => activity.title !== '' && activity !== undefined),
      byMonth: this.groupByMonth(this.appendGender(activites, users), 'time')
    });
  }

  getDatabaseCount(db: string) {
    return forkJoin([
      this.couchService.get(db),
      this.couchService.get(db + '/_design_docs')
    ]).pipe(map(([ schema, ddocs ]) => schema.doc_count - ddocs.total_rows));
  }

  getChildDatabaseCounts(code: string) {
    return this.couchService.get('child_statistics/' + code);
  }

  getAdminActivities({ planetCode, tillDate, domain }: { planetCode?: string, tillDate?: number, domain?: string }) {
    const selector = planetCode ? { createdOn: planetCode, ...this.timeFilter('time', tillDate) } : { _id: { $gt: null } };
    const fields = [ 'parentCode', 'createdOn', 'type', 'time' ];
    return this.couchService.findAll('admin_activities', findDocuments(selector, fields), { domain })
      .pipe(map(adminActivities => this.groupBy(adminActivities, [ 'parentCode', 'createdOn', 'type' ], { maxField: 'time' })));
  }

  mostRecentAdminActivities(planet, logins, adminActivities) {
    const adminName = planet.adminName.split('@')[0];
    const findPlanetLog = (item: any) => item.createdOn === planet.code && item.parentCode === planet.parentCode;
    const findAdminActivity = (type: any) => (activity: any) => activity.type === type && findPlanetLog(activity);
    return ({
      lastAdminLogin: logins.find((item: any) => item.user === adminName && findPlanetLog(item)),
      lastUpgrade: adminActivities.find(findAdminActivity('upgrade')),
      lastSync: adminActivities.find(findAdminActivity('sync'))
    });
  }

  private usersByName(users: any[]): Map<string, any> {
    return users.reduce((byName: Map<string, any>, user: any) => {
      if (user.name && !byName.has(user.name)) {
        byName.set(user.name, user);
      }
      return byName;
    }, new Map());
  }

  private genderOfActivity(item: any, users: Map<string, any>) {
    return users.get(item.user)?.gender;
  }

  private ageOfActivity(item: any, time: number | Date, users: Map<string, any>) {
    return item.age ?? ageFromUser(time, users.get(item.user)) ?? '';
  }

  demographicsFor(time: number | Date, users: any[]) {
    const byName = this.usersByName(users);
    return (item: any) => ({
      age: this.ageOfActivity(item, time, byName),
      gender: this.genderOfActivity(item, byName)
    });
  }

  appendGender(array, users: any[]) {
    const byName = this.usersByName(users);
    return array.map((item: any) => ({
      ...item,
      gender: this.genderOfActivity(item, byName)
    }));
  }

  appendAge(array, time: number | Date, users: any[]) {
    const byName = this.usersByName(users);
    return array.map((item: any) => ({
      ...item,
      age: this.ageOfActivity(item, time, byName)
    }));
  }

  appendUserDemographics(array, time: number | Date, users: any[]) {
    const demographics = this.demographicsFor(time, users);
    return array.map((item: any) => ({ ...item, ...demographics(item) }));
  }

  timeFilter(field, time) {
    return time !== undefined ? { [field]: { $gt: time } } : {};
  }

  private filterByUsers(records, users?: any[]) {
    return users ? records.filter(rec => users.findIndex((u: any) => u.name === rec.user || u.name === rec.user.name) > -1) : records;
  }

  minTime(activities, timeField: string) {
    return activities.reduce(
      (minTime, { [timeField as keyof object]: time }) => minTime && minTime < time ? minTime : time, undefined
    ) ?? 0;
  }

  planetTypeText(planetType) {
    return planetType === 'nation' ? $localize`Nation` : $localize`Community`;
  }

  planetDetailsTitle(planetType) {
    return planetType === 'nation' ? $localize`Nation Details` : $localize`Community Details`;
  }

  editPlanetNameTitle(planetType) {
    return planetType === 'nation' ? $localize`Edit Nation Name` : $localize`Edit Community Name`;
  }

  planetNameUpdatedMessage(planetType) {
    return planetType === 'nation' ? $localize`Nation name updated.` : $localize`Community name updated.`;
  }

  planetNameUpdateErrorMessage(planetType) {
    return planetType === 'nation' ?
      $localize`There was an error updating Nation name` :
      $localize`There was an error updating Community name`;
  }

  viewPlanetDetails(planet) {
    this.dialog.open(DialogsViewComponent, {
      width: '600px',
      autoFocus: false,
      data: {
        allData: planet,
        title: this.planetDetailsTitle(planet.planetType)
      }
    });
  }

  courseProgressReport() {
    return forkJoin([
      this.couchService.get('courses_progress/_design/courses_progress/_view/enrollment?group=true'),
      this.couchService.get('courses_progress/_design/courses_progress/_view/completion?group=true'),
      this.couchService.get('courses_progress/_design/courses_progress/_view/steps?group=true'),
      this.couchService.findAll('courses', findDocuments({ _id: { $gt: null } }, [ '_id', 'courseTitle', 'steps' ]))
    ]).pipe(map(([ { rows: enrollments }, { rows: completions }, { rows: steps }, courses ]) => ({
      courses: courses.map(course => ({
        steps: course.steps.length,
        exams: course.steps.filter(step => step.exam).length,
        _id: course._id
      })),
      enrollments: enrollments.map(({ key, value }) => ({ ...key, time: value.min })),
      completions: completions.filter(({ key, value }) => {
        const course = courses.find(c => c._id === key.courseId);
        return course && value.count === course.steps.length;
      })
        .map(({ key, value }) => ({ ...key, time: value.max, stepCount: value.count })),
      steps: steps.map(({ key, value }) => {
        const course = courses.find(c => c._id === key.courseId);
        return { ...key, time: value.max, title: course ? course.courseTitle : '' };
      })
    })));
  }

  getChatHistory() {
    return this.httpClient.get<any[]>(this.chatUsageUrl, { withCredentials: true });
  }

  groupChatUsage(chats: any, users: any[]) {
    return ({
      byMonth: this.groupByMonth(this.appendGender(chats, users), 'createdDate', '_id')
    });
  }

  getVoicesCreated(planetCode: string) {
    return this.couchService.findAll('news', this.selector(planetCode))
      .pipe(map((voices: any[]) => voices.filter((voice: any) => !voice.deletedDate)));
  }

  groupVoicesCreated(voices: any[], users: any[]) {
    return ({
      byMonth: this.groupByMonth(this.appendGender(voices, users), 'time', '_id')
    });
  }

  groupStepCompletion(steps: any[], users: any[]) {
    return ({
      byMonth: this.groupByMonth(this.appendGender(steps, users), 'time', 'userId')
    });
  }

  getDateRange(timeFilter: string, minDate: Date): { startDate: Date, endDate: Date, showCustomDateFields: boolean } {
    const now = new Date();
    const endDate = now;
    let startDate: Date;
    const showCustomDateFields = timeFilter === 'custom';

    if (timeFilter === 'custom') {
      return { startDate: null, endDate: null, showCustomDateFields };
    }

    switch (timeFilter) {
      case '24h':
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 1);
        break;
      case '7d':
        startDate = new Date(now);
        startDate.setDate(now.getDate() - 7);
        break;
      case '1m':
        startDate = startOfDay(subtractMonthsClamped(now, 1));
        break;
      case '3m':
        startDate = startOfDay(subtractMonthsClamped(now, 3));
        break;
      case '6m':
        startDate = startOfDay(subtractMonthsClamped(now, 6));
        break;
      case '12m':
        startDate = startOfDay(subtractMonthsClamped(now, 12));
        break;
      case 'all':
        startDate = minDate;
        break;
      default:
        return { startDate: minDate, endDate, showCustomDateFields: false };
    }
    return { startDate, endDate, showCustomDateFields };
  }
}
