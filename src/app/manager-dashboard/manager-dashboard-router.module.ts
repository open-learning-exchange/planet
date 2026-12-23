import { NgModule, inject } from '@angular/core';
import { Routes, RouterModule, Router } from '@angular/router';
import { StateService } from '@shared/state.service';
import { ManagerDashboardComponent } from './manager-dashboard.component';
import { RequestsComponent } from './requests/requests.component';
import { ManagerSyncComponent } from './manager-sync.component';
import { ManagerFetchComponent } from './manager-fetch.component';
import { ManagerAIServicesComponent } from './manager-settings/manager-aiservices.component';
import { ManagerDashboardConfigurationComponent } from './manager-dashboard-configuration.component';
import { ManagerCurrencyComponent } from './manager-settings/manager-currency.component';
import { ReportsComponent } from './reports/reports.component';
import { ReportsDetailComponent } from './reports/reports-detail/reports-detail.component';
import { PendingComponent } from './pending/pending.component';
import { ReportsMyPlanetComponent } from './reports/myplanet/reports-myplanet.component';
import { LogsMyPlanetComponent } from './reports/myplanet/logs-myplanet.component';

const routes: Routes = [
  { path: '', component: ManagerDashboardComponent },
  { path: 'aiservices', component: ManagerAIServicesComponent },
  { path: 'currency', component: ManagerCurrencyComponent },
  { path: 'certifications', loadChildren: () => import('./certifications/certifications.module').then(m => m.CertificationsModule) },
  { path: 'challenges', loadChildren: () => import('./challenges/challenges-router.module').then(m => m.ChallengesRouterModule) },
  { path: 'sync', component: ManagerSyncComponent },
  { path: 'fetch', component: ManagerFetchComponent },
  { path: 'meetups', loadChildren: () => import('../meetups/meetups.module').then(m => m.MeetupsModule), data: { parent: true } },
  { path: 'courses', loadChildren: () => import('../courses/courses.module').then(m => m.CoursesModule), data: { parent: true } },
  { path: 'surveys', loadChildren: () => import('../surveys/surveys.module').then(m => m.SurveysModule) },
  { path: 'surveys/:surveyId', loadChildren: () => import('../submissions/submissions.module').then(m => m.SubmissionsModule) },
  { path: 'resources', loadChildren: () => import('../resources/resources.module').then(m => m.ResourcesModule), data: { parent: true } },
  { path: 'configuration', component: ManagerDashboardConfigurationComponent, data: { update: true } },
  { path: 'users', loadChildren: () => import('../users/users.module').then(m => m.UsersModule) },
  { path: 'reports', component: ReportsComponent },
  { path: 'reports/detail', component: ReportsDetailComponent },
  { path: 'reports/pending', component: PendingComponent },
  { path: 'reports/myplanet', component: ReportsMyPlanetComponent },
  { path: 'logs/myplanet', component: LogsMyPlanetComponent },
  {
    path: 'requests',
    component: RequestsComponent,
    canActivate: [ () => inject(StateService).configuration.planetType !== 'community' || inject(Router).createUrlTree([ '/manager' ]) ]
  }
];

@NgModule({
  imports: [ RouterModule.forChild(routes) ],
  exports: [ RouterModule ]
})
export class ManagerDashboardRouterModule {}
