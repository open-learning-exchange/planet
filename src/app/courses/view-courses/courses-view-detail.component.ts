import { Component, Input, Inject, OnInit, OnDestroy } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import {
  MAT_DIALOG_DATA, MatDialogRef, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose
} from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { filter, take, takeUntil } from 'rxjs/operators';
import { DatePipe } from '@angular/common';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButton } from '@angular/material/button';

import { StateService } from '@shared/state.service';
import { UserService } from '@shared/auth/user.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { languages } from '@shared/language/languages';
import { PlanetRatingComponent } from '@shared/ratings/planet-rating.component';
import { LanguageLabelComponent } from '@shared/language/language-label.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { coverUrl } from '@shared/ui/cover';

import * as constants from '../courses.constants';
import { CoursesService } from '../courses.service';
import { CoursesProgressBarComponent } from '../progress-courses/courses-progress-bar.component';

@Component({
  selector: 'planet-courses-detail',
  templateUrl: './courses-view-detail.component.html',
  styles: [ `.course-cover {
    display: block;
    width: 180px;
    height: 180px;
    object-fit: cover;
    border-radius: 4px;
    margin-bottom: 1rem;
  }` ],
  imports: [PlanetRatingComponent, LanguageLabelComponent, PlanetMarkdownComponent, DatePipe]
})
export class CoursesViewDetailComponent {

  @Input() courseDetail: any = {};
  @Input() parent = false;
  planetConfiguration = this.stateService.configuration;
  gradeOptions: any = constants.gradeLevels;
  subjectOptions: any = constants.subjectLevels;
  languageOptions: any = languages;

  constructor(
    private stateService: StateService
  ) {}

  coverImageUrl() {
    return coverUrl('courses', this.courseDetail, this.parent ? this.planetConfiguration.parentDomain : undefined);
  }
}

@Component({
  template: `
    @if (courseDetail) {
      <h3 mat-dialog-title>{{courseDetail.courseTitle}}</h3>
      <mat-dialog-content>
        @if (isUserEnrolled && courseDetail.steps?.length) {
          <div class="course-progress">
            <span i18n>myProgress:</span>
            <planet-courses-progress-bar [course]="courseDetail" [courseProgress]="progress" [canManage]="canManage">
            </planet-courses-progress-bar>
          </div>
        }
        <planet-courses-detail [courseDetail]="courseDetail"></planet-courses-detail>
      </mat-dialog-content>
      <mat-dialog-actions>
        <button mat-dialog-close mat-raised-button i18n>Close</button>
        <button mat-dialog-close mat-raised-button color="primary" (click)="routeToCourses(courseDetail._id)" i18n>View Course</button>
      </mat-dialog-actions>
    }
    `,
  imports: [
    MatDialogTitle, CdkScrollable, MatDialogContent, CoursesViewDetailComponent, CoursesProgressBarComponent,
    MatDialogActions, MatButton, MatDialogClose
  ]
})
export class CoursesViewDetailDialogComponent implements OnInit, OnDestroy {

  courseDetail;
  progress: any[] = [];
  isUserEnrolled = false;
  canManage = false;
  onDestroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private dialogRef: MatDialogRef<CoursesViewDetailDialogComponent>,
    private coursesService: CoursesService,
    private dialogsLoadingService: DialogsLoadingService,
    private userService: UserService
  ) {}

  ngOnInit() {
    this.dialogsLoadingService.start();
    this.coursesService.requestCourse({ courseId: this.data.courseId, forceLatest: true });
    this.coursesService.courseUpdated$.pipe(take(1)).subscribe(({ course, progress }) => {
      this.courseDetail = course;
      this.progress = progress;
      this.isUserEnrolled = this.userService.shelf.courseIds.includes(course._id);
      this.canManage = this.coursesService.canManageCourse(course);
      this.dialogsLoadingService.stop();
    });
    this.coursesService.courseNotFound$.pipe(
      filter(courseId => courseId === this.data.courseId),
      takeUntil(this.onDestroy$)
    ).subscribe(() => {
      this.dialogsLoadingService.stop();
      this.dialogRef.close();
    });
    this.coursesService.courseTagsListener$().pipe(
      filter(({ courseId }) => courseId === this.courseDetail?._id),
      takeUntil(this.onDestroy$)
    ).subscribe(({ tags }) => this.courseDetail = { ...this.courseDetail, tags });
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  routeToCourses(courseId) {
    const navigationExtras = this.data.returnState ? { state: { returnState: this.data.returnState } } : { relativeTo: this.route };
    this.router.navigate([ '../../courses/view/', courseId ], navigationExtras);
  }
}
