import { Router, ActivatedRoute } from '@angular/router';
import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions, MatDialogClose } from '@angular/material/dialog';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { ResourcesViewerComponent } from './resources-viewer.component';
import { MatButton } from '@angular/material/button';

@Component({
  template: `
    <mat-dialog-content>
      <planet-resources-viewer [isDialog]="true" [resourceId]="data.resourceId"></planet-resources-viewer>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-dialog-close mat-raised-button i18n>Close</button>
      <button mat-raised-button color="primary" (click)="viewResources()" i18n>View Resource</button>
    </mat-dialog-actions>
  `,
  styles: [`
    planet-resources-viewer {
      display: block;
      height: 100%;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CdkScrollable, MatDialogContent, ResourcesViewerComponent, MatDialogActions, MatButton, MatDialogClose]
})
export class ResourcesViewerDialogComponent {

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: any,
    private dialogRef: MatDialogRef<ResourcesViewerDialogComponent>,
    private router: Router,
    private route: ActivatedRoute
  ) {}

  viewResources() {
    this.dialogRef.close();
    const navigationExtras = this.data.returnState ? { state: { returnState: this.data.returnState } } : { relativeTo: this.route };
    this.router.navigate([ `/resources/view/${this.data.resourceId}` ], navigationExtras);
  }

}
