import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { UnsavedChangesGuard } from '@shared/unsaved-changes/unsaved-changes.guard';
import { ChallengesTimelineComponent } from './challenges-timeline.component';
import { ChallengesEditorComponent } from './challenges-editor.component';

const routes: Routes = [
  { path: '', component: ChallengesTimelineComponent },
  { path: 'add', component: ChallengesEditorComponent, canDeactivate: [ UnsavedChangesGuard ] },
  { path: 'update/:id', component: ChallengesEditorComponent, canDeactivate: [ UnsavedChangesGuard ] }
];

@NgModule({
  imports: [ RouterModule.forChild(routes) ],
  exports: [ RouterModule ]
})
export class ChallengesRouterModule {}
