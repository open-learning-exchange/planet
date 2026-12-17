import { Component, OnInit, OnDestroy } from '@angular/core';
import { Router, ActivatedRoute, ParamMap, RouterLink } from '@angular/router';
import { Subject, combineLatest } from 'rxjs';
import { switchMap, takeUntil, auditTime } from 'rxjs/operators';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatTabGroup, MatTab } from '@angular/material/tabs';

import { CertificationsService } from '@shared/certifications/certifications.service';

import { TableState, UsersTableComponent } from '../../users/users-table.component';
import { CoursesService } from '../../courses/courses.service';
import { UsersService } from '../../users/users.service';
import { CoursesComponent } from '../../courses/courses.component';

@Component({
  templateUrl: './certifications-view.component.html',
  styles: [`
    .view-container {
      display: flex;
      flex-direction: column;
    }

    mat-tab-group {
      min-height: 0;
    }

    .placeholder-message {
      margin-top: 20px;
      display: block;
    }

    planet-users-table {
      display: block;
      height: 100%;
    }
  `],
  imports: [MatToolbar, MatIconButton, RouterLink, MatIcon, MatButton, MatTabGroup, MatTab, CoursesComponent, UsersTableComponent]
})
export class CertificationsViewComponent implements OnInit, OnDestroy {

  certification: any = { courseIds: [] };
  certifiedMembers: any[] = [];
  hasDeletedCourse = false;
  certifiedTableState = new TableState();
  onDestroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private certificationsService: CertificationsService,
    private coursesService: CoursesService,
    private usersService: UsersService,
  ) {}

  ngOnInit() {
    this.route.paramMap.pipe(
      switchMap((paramMap: ParamMap) => this.certificationsService.getCertification(paramMap.get('id'))),
      switchMap(certification => {
        this.certification = certification;
        return combineLatest(
          this.coursesService.coursesListener$(),
          this.usersService.usersListener(true),
          this.coursesService.progressListener$()
        );
      }),
      auditTime(500),
      takeUntil(this.onDestroy$)
    ).subscribe(([ courses, users, progress ]: [ any[], any[], any ]) => {
      this.setCertifiedMembers(courses, users, progress);
    });
    this.coursesService.requestCourses();
    this.usersService.requestUsers();
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  setCertifiedMembers(courses, users, progress) {
    if (this.certification.courseIds.length === 0 || !progress) {
      return;
    }
    this.hasDeletedCourse = this.certification.courseIds.some(id => !courses.some(course => course._id === id));
    this.certifiedMembers = this.certificationsService.certifiedUsers(this.certification, courses, progress, users).map(user => ({
      ...user, dateCertified: this.certificationsService.dateCertified(this.certification, courses, progress, user)
    }));
  }

  routeToEdit(certificationId) {
    this.router.navigate([ '../../update', certificationId ], { relativeTo: this.route });
  }

}
