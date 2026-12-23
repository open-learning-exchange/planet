import { Injectable } from '@angular/core';
import { EMPTY, Subject, forkJoin, merge, of, throwError } from 'rxjs';
import { switchMap, map, filter, take, tap, catchError, finalize } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { findDocuments, inSelector } from '@shared/database/mango-queries';
import { RatingService } from '@shared/ratings/rating.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { TagsService } from '@shared/forms/tags/tags.service';
import { dedupeObjectArray } from '@shared/utils';
import { MarkdownImagesService } from '@shared/markdown/markdown-images.service';
import { UploadService } from '@shared/uploads/upload.service';

import { UsersService } from '../users/users.service';
import { remapCourseProgressDocs } from './courses.utils';

export interface CourseAuthorizationContext {
  readOnly?: boolean;
}

// Service for updating and storing active course for single course views.
@Injectable({
  providedIn: 'root'
})
export class CoursesService {
  private dbName = 'courses';
  private progressDb = 'courses_progress';
  private activeCourse: any = {};
  get course() {
    return this.activeCourse;
  }
  set course(newCourse: any) {
    this.activeCourse = { ...this.activeCourse, ...newCourse };
  }
  progress: any;
  private courseUpdated = new Subject<{ progress: any, course: any }>();
  courseUpdated$ = this.courseUpdated.asObservable();
  private courseNotFound = new Subject<string>();
  courseNotFound$ = this.courseNotFound.asObservable();
  private courseTagsUpdated = new Subject<{ courseId: string, planetField: string, tags: any[] }>();
  private coursesUpdated = new Subject<{ parent: boolean, planetField: string, courses: any[] }>();
  private progressUpdated = new Subject<{ parent: boolean, planetField: string, progress: any[] }>();
  progressUpdateInProgress = false;
  private queuedProgress: Parameters<CoursesService['updateProgress']>;
  stepIndex: any;
  returnUrl: string;
  local = { courses: [], ratings: [], tags: [], courses_progress: [] };
  parent = { courses: [], ratings: [], tags: [], courses_progress: [] };
  isReady = { local: false, parent: false };
  private tagsLoaded = { local: false, parent: false };

  constructor(
    private couchService: CouchService,
    private userService: UserService,
    private ratingService: RatingService,
    private planetMessageService: PlanetMessageService,
    private stateService: StateService,
    private tagsService: TagsService,
    private markdownImagesService: MarkdownImagesService,
    private usersService: UsersService,
    private uploadService: UploadService
  ) {
    const handleStateRes = (res: any, dataName: string) => {
      if (res !== undefined) {
        this.isReady[res.planetField] = dataName === this.dbName ? true : this.isReady[res.planetField];
        this[res.planetField][dataName] = res.newData;
        this.mergeData(this[res.planetField], res.planetField, res.planetField === 'parent');
      }
    };
    this.ratingService.ratingsUpdated$.subscribe((res: any) => {
      if (res !== undefined) {
        const planetField = res.parent ? 'parent' : 'local';
        this[planetField].ratings = res.ratings;
        this.mergeData(this[planetField], planetField, res.parent);
      }
    });
    this.stateService.couchStateListener('tags').subscribe((res: any) => {
      handleStateRes(res, 'tags');
      if (res !== undefined) {
        this.tagsLoaded[res.planetField] = true;
        if (this.activeCourse._id) {
          this.courseTagsUpdated.next({
            courseId: this.activeCourse._id, planetField: res.planetField, tags: this.courseTags(this.activeCourse, res.newData)
          });
        }
      }
    });
    this.stateService.couchStateListener(this.dbName).subscribe((res: any) => handleStateRes(res, this.dbName));
    this.stateService.couchStateListener(this.progressDb).subscribe((res: any) => handleStateRes(res, this.progressDb));
  }

  canManageCourse(course: any, context: CourseAuthorizationContext = {}): boolean {
    if (!course || context.readOnly) {
      return false;
    }
    const user = this.userService.get();
    return user.isUserAdmin === true || course.creator === `${user.name}@${this.stateService.configuration.code}`;
  }

  requestCourses(parent = false) {
    this.stateService.requestData(this.dbName, parent ? 'parent' : 'local');
    this.stateService.requestData(this.progressDb, parent ? 'parent' : 'local');
    this.stateService.requestData('tags', parent ? 'parent' : 'local');
    this.ratingService.newRatings(parent);
  }

  mergeData({ courses, courses_progress, ratings, tags }, planetField = 'local', parent = false) {
    tags = tags.map(this.tagsService.fillSubTags);
    const data = courses.map((course: any) => ({
      doc: course,
      _id: course._id,
      _rev: course._rev,
      progress: courses_progress.filter((p: any) => p.courseId === course._id && p.userId === this.userService.get()._id) || [],
      rating: this.ratingService.createItemList([ course ], ratings)[0].rating,
      tags: this.courseTags(course, tags)
    }));
    this.coursesUpdated.next({ courses: data, planetField, parent });
    this.progressUpdated.next({ progress: courses_progress, planetField, parent });
  }

  coursesListener$(reqParent = false) {
    return this.coursesUpdated.pipe(
      filter(({ parent, planetField }) => parent === reqParent && this.isReady[planetField]),
      map(({ courses }) => courses),
    );
  }

  progressListener$(reqParent = false) {
    return this.progressUpdated.pipe(filter(res => res.parent === reqParent), map(res => res.progress));
  }

  courseTagsListener$(reqParent = false) {
    return this.courseTagsUpdated.pipe(filter(res => res.planetField === (reqParent ? 'parent' : 'local')));
  }

  progressLearnerListener$(parent = false) {
    return this.coursesListener$(parent).pipe(
      map((response) => response ? response.filter((course: any) => course.progress.length > 0) : response)
    );
  }

  updateCourse({ course, progress }) {
    this.course = course;
    this.courseUpdated.next({ course, progress });
  }

  // Components call this to get details of one course and associated progress.
  // If the id already matches what is stored on the service, return that.
  // Or will get new version if forceLatest set to true
  // Always queries CouchDB for the latest progress by the logged in user
  requestCourse({ courseId, forceLatest = false, parent = false }, opts: any = {}) {
    const planetField = parent ? 'parent' : 'local';
    opts = { ...opts, domain: parent ? this.stateService.configuration.parentDomain : '' };
    const obs = [ parent ? of([]) : this.findOneCourseProgress(courseId) ];
    if (!forceLatest && courseId === this.course._id) {
      obs.push(of(this.course));
    } else {
      obs.push(this.couchService.get(this.dbName + '/' + courseId, opts).pipe(catchError(error => {
        if (error.status !== 404) {
          return throwError(() => error);
        }
        this.planetMessageService.showAlert($localize`Course does not exist`);
        this.courseNotFound.next(courseId);
        return EMPTY;
      })));
    }
    obs.push(this.ratingService.getRatings({ itemIds: [ courseId ], type: 'course' }, opts));
    obs.push(this.usersService.usersListener(true).pipe(take(1)));
    forkJoin(obs).subscribe(([ progress, course, ratings, users ]: [ any[], any, any, any[] ]) => {
      this.progress = progress;
      course.creatorDoc = users.find(user => `${user.doc.name}@${user.doc.planetCode}` === course.creator);
      this.updateCourse({
        progress,
        course: { ...this.ratingService.createItemList([ course ], ratings)[0], tags: this.courseTags(course, this[planetField].tags) }
      });
    });
    if (!this.tagsLoaded[planetField]) {
      this.stateService.requestData('tags', planetField);
    }
    this.usersService.requestUserData();
  }

  private courseTags(course: any, tags: any[]) {
    return this.tagsService.attachTagsToDocs(this.dbName, [ course ], tags)[0].tags;
  }

  reset() {
    this.activeCourse = {};
    this.stepIndex = -1;
    this.returnUrl = '';
  }

  getDraft(courseId = 'new') {
    const draft = localStorage.getItem(this.draftKey(courseId));
    return draft === null ? undefined : JSON.parse(draft);
  }

  saveDraft(course: any, courseId = 'new') {
    localStorage.setItem(this.draftKey(courseId), JSON.stringify(course));
  }

  deleteDraft(courseId = 'new') {
    localStorage.removeItem(this.draftKey(courseId));
  }

  private draftKey(courseId: string) {
    return `courseDraft:${this.userService.get().name}:${courseId}`;
  }

  updateProgress({ courseId, stepNum, passed = true }, userId?) {
    if (this.progressUpdateInProgress === true) {
      this.queuedProgress = [ { courseId, stepNum, passed }, userId ];
      return;
    }
    this.progressUpdateInProgress = true;
    const configuration = this.stateService.configuration;
    const newProgress = { stepNum, courseId, passed,
      userId: userId || this.userService.get()._id, createdOn: configuration.code, parentCode: configuration.parentCode,
      updatedDate: this.couchService.datePlaceholder
    };
    this.findOneCourseProgress(courseId, userId).pipe(switchMap((progress: any[] = []) => {
      const currentProgress: any[] = progress.length > 0 ? progress.filter((p: any) => p.stepNum === stepNum) : [];
      if (currentProgress.length === 1 && currentProgress.every(current => current.passed === newProgress.passed)) {
        return of({});
      }
      return this.couchService.bulkDocs(this.progressDb, this.newProgressDocs(currentProgress, newProgress));
    }), finalize(() => {
      this.progressUpdateInProgress = false;
      const queued = this.queuedProgress;
      this.queuedProgress = undefined;
      if (queued) {
        this.updateProgress(...queued);
      }
    })).subscribe(() => {
      this.requestCourse({ courseId });
    });
  }

  newProgressDocs(currentProgressDocs: any[], newProgress: any) {
    return currentProgressDocs.length === 0 ?
      [ { createdDate: this.couchService.datePlaceholder, ...newProgress } ] :
      currentProgressDocs.map((current, index) => index === 0 ?
        { createdDate: this.couchService.datePlaceholder, ...current, ...newProgress,
          passed: currentProgressDocs.some(doc => doc.passed) || newProgress.passed } :
        { ...current, _deleted: true }
      );
  }

  remapCourseProgress(courseId: string, stepMap: Map<number, number>, oldStepCount: number) {
    const changed = Array.from({ length: oldStepCount }, (_, index) => index + 1)
      .some(stepNum => stepMap.get(stepNum) !== stepNum);
    if (!courseId || !changed) {
      return of([]);
    }
    // Communities only push progress, so editing their copies here would conflict with their next update
    return this.couchService.findAll(this.progressDb, findDocuments({
      courseId,
      createdOn: this.stateService.configuration.code
    })).pipe(
      switchMap((docs: any[] = []) => {
        const updates = remapCourseProgressDocs(docs, stepMap, oldStepCount);
        return updates.length ? this.couchService.bulkDocs(this.progressDb, updates) : of([]);
      })
    );
  }

  attachedItemsOfCourses(courses: any[]) {
    return courses.reduce((attached, course) => {
      course.steps.forEach(step => {
        attached.resources = attached.resources.concat(step.resources || []);
        attached.exams = attached.exams.concat(step.exam ? [ step.exam ] : []);
      });
      return attached;
    }, { resources: [], exams: [] });
  }

  findCourses(ids, opts) {
    return this.couchService.findAll(this.dbName, findDocuments({ _id: inSelector(ids) }), opts);
  }

  libraryStepResources(course: any, parent = false) {
    const copies = course.steps.flatMap(step => step.resources);
    const ids = [ ...new Set<string>(copies.map(resource => resource._id)) ];
    if (ids.length === 0) {
      return of(new Map<string, any>());
    }
    const opts = { domain: parent ? this.stateService.configuration.parentDomain : '' };
    return merge(of(undefined), this.uploadService.saved$.pipe(filter(docId => ids.includes(docId)))).pipe(
      switchMap(() => this.couchService.post('resources/_find', findDocuments({ _id: { $in: ids } }, 0, 0, ids.length), opts).pipe(
        map(({ docs }: { docs: any[] }) => new Map<string, any>(docs.map(doc => [ doc._id, doc ]))),
        catchError(() => of(new Map<string, any>(copies.map(resource => [ resource._id, resource ]))))
      ))
    );
  }

  coursesUsingResources(resourceIds: string[]) {
    return this.couchService.findAll(this.dbName, findDocuments(
      { steps: { $elemMatch: { resources: { $elemMatch: { _id: { $in: resourceIds } } } } } }, [ 'courseTitle' ]
    ));
  }

  findProgress(ids, opts) {
    const userQuery = opts.allUsers ? {} : { userId: this.userService.get()._id };
    return this.couchService.findAll(
      this.progressDb,
      findDocuments({ courseId: inSelector(ids), ...userQuery }), opts
    );
  }

  findOneCourseProgress(courseId: string, userId?) {
    return this.couchService.findAll(this.progressDb, findDocuments({
      userId: userId || this.userService.get()._id,
      courseId
    }));
  }

  courseResignAdmission(courseId, type, courseTitle?) {
    const title = courseTitle || this.getCourseNameFromId(courseId) || $localize`Selected course`;
    const remove = type === 'resign';
    const changedIds = this.changedCourseIds([ courseId ], remove);
    return this.updateCourseShelf(changedIds, remove, title).pipe(map((shelf) => {
      if (changedIds.length) {
        this.planetMessageService.showMessage(
          remove ? $localize`Removed from myCourses: ${title}` : $localize`Course added to your dashboard: ${title}`
        );
      }
      return shelf;
    }));
  }

  getCourseNameFromId(courseId, parent = false) {
    return this[parent ? 'parent' : 'local'].courses.find((course) => course._id === courseId)?.courseTitle;
  }

  courseAdmissionMany(courseIds, type, parent = false) {
    const remove = type === 'remove';
    const changedIds = this.changedCourseIds(courseIds, remove);
    const prefix = changedIds.length > 1 ?
      $localize`${changedIds.length} courses` :
      this.getCourseNameFromId(changedIds[0], parent) || $localize`Selected course`;
    return this.updateCourseShelf(changedIds, remove, prefix).pipe(map((shelf) => {
      if (changedIds.length) {
        this.planetMessageService.showMessage(
          remove ? $localize`Removed from myCourses: ${prefix}` : $localize`Added to myCourses: ${prefix} `
        );
      }
      return shelf;
    }));
  }

  private changedCourseIds(courseIds: string[], remove: boolean) {
    const shelfIds: string[] = this.userService.shelf.courseIds;
    return courseIds.filter((id, index) => courseIds.indexOf(id) === index && shelfIds.includes(id) === remove);
  }

  private updateCourseShelf(changedIds: string[], remove: boolean, label: string) {
    if (changedIds.length === 0) {
      return of(this.userService.shelf);
    }
    return this.userService.changeShelf(changedIds, 'courseIds', remove ? 'remove' : 'add').pipe(
      map(({ shelf }) => shelf),
      tap({ error: () => this.planetMessageService.showAlert(
        remove ? $localize`There was an error removing ${label}` : $localize`There was an error adding ${label}`
      ) })
    );
  }

  stepResourceSort(a: { title: string }, b: { title: string }) {
    return a.title.localeCompare(b.title);
  }

  courseActivity(type: string, course: any, courseStep?: number) {
    this.userService.getCurrentSession().pipe(switchMap(currentSession => {
      const data = {
        courseId: course._id,
        title: course.courseTitle,
        user: this.userService.get().name,
        type,
        courseStep,
        time: this.couchService.datePlaceholder,
        createdOn: this.stateService.configuration.code,
        parentCode: this.stateService.configuration.parentCode,
        session: currentSession._id
      };
      return this.couchService.updateDocument('course_activities', data);
    })).subscribe((response) => {}, (error) => console.log('Error'));
  }

  stepHasExamSurveyBoth(step): 'exam' | 'survey' | 'both' | undefined {
    const possibleTypes: ('exam' | 'survey')[] = [ 'exam', 'survey' ];
    const types: ('exam' | 'survey')[] = possibleTypes
      .filter((type: 'exam' | 'survey') => step[type] && step[type].questions && step[type].questions.length > 0);
    return types.length > 1 ? 'both' : types[0];
  }

  storeMarkdownImages(course) {
    const markdownText = (item: { description: any }) => item.description.text === undefined ? item.description : item.description.text;
    const imagesArray = (item: { description: any }) =>
      this.markdownImagesService.createImagesArray(item, markdownText(item), 'description');
    const stepExams = (course.steps || []).flatMap(step => [ step.exam, step.survey ]).filter(exam => exam);
    const stepExamImages = stepExams.flatMap(exam => exam.images || []);
    const examMarkdown = stepExams.flatMap(exam => [
      exam.description || '',
      ...(exam.questions || []).map(question => question.body || '')
    ]);
    const images = dedupeObjectArray(
      [ course.images || [], imagesArray(course), (course.steps || []).map(step => imagesArray(step)), stepExamImages ].flat(2),
      [ 'resourceId' ]
    );
    return {
      ...course,
      description: markdownText(course),
      steps: (course.steps || []).map(step => ({ ...step, description: markdownText(step), images: undefined })),
      images: this.markdownImagesService.filterMissingImages(
        [ markdownText(course), ...(course.steps || []).map(step => markdownText(step)), ...examMarkdown ], images
      )
    };
  }

}
