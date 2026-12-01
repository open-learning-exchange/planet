import { Component, Input, Inject, OnInit, OnChanges, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { filter, take, takeUntil } from 'rxjs/operators';
import { DatePipe } from '@angular/common';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButton } from '@angular/material/button';

import { StateService } from '@shared/state.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { languages } from '@shared/language/languages';
import { PlanetRatingComponent } from '@shared/ratings/planet-rating.component';
import { LanguageLabelComponent } from '@shared/language/language-label.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { couchAttachmentUrl } from '@shared/utils';

import * as constants from '../courses.constants';
import { CoursesService } from '../courses.service';
import { environment } from '../../../environments/environment';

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
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [PlanetRatingComponent, LanguageLabelComponent, PlanetMarkdownComponent, DatePipe]
})
export class CoursesViewDetailComponent implements OnChanges {

  @Input() courseDetail: any = {};
  @Input() parent = false;
  planetConfiguration = this.stateService.configuration;
  imageSource: 'parent' | 'local' = 'local';
  gradeOptions: any = constants.gradeLevels;
  subjectOptions: any = constants.subjectLevels;
  languageOptions: any = languages;

  constructor(
    private stateService: StateService
  ) {}

  ngOnChanges() {
    this.imageSource = this.parent === true ? 'parent' : 'local';
  }

  coverImageUrl() {
    const base = this.imageSource === 'parent' ?
      `${environment.parentProtocol}://${this.planetConfiguration.parentDomain}` :
      environment.couchAddress;
    return couchAttachmentUrl(base, 'courses', this.courseDetail._id, this.courseDetail.coverFileName);
  }
}

@Component({
  template: `
    @if (courseDetail) {
      <h3 mat-dialog-title>{{courseDetail.courseTitle}}</h3>
      <mat-dialog-content>
        <planet-courses-detail [courseDetail]="courseDetail"></planet-courses-detail>
      </mat-dialog-content>
      <mat-dialog-actions>
        <button mat-dialog-close mat-raised-button i18n>Close</button>
        <button mat-dialog-close mat-raised-button color="primary" (click)="routeToCourses(courseDetail._id)" i18n>View Course</button>
      </mat-dialog-actions>
    }
    `,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [MatDialogTitle, CdkScrollable, MatDialogContent, CoursesViewDetailComponent, MatDialogActions, MatButton, MatDialogClose]
})
export class CoursesViewDetailDialogComponent implements OnInit, OnDestroy {

  courseDetail;
  onDestroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    @Inject(MAT_DIALOG_DATA) public data: any,
    private coursesService: CoursesService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  ngOnInit() {
    this.dialogsLoadingService.start();
    this.coursesService.requestCourse({ courseId: this.data.courseId, forceLatest: true });
    this.coursesService.courseUpdated$.pipe(take(1)).subscribe(({ course }) => {
      this.courseDetail = course;
      this.dialogsLoadingService.stop();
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
