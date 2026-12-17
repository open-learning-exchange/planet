import { Component, Input, ViewChild } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatButton } from '@angular/material/button';

import { couchAttachmentUrl } from '@shared/utils';

import { hasResourceFile } from '../resources.utils';

import { environment } from '../../../environments/environment';
import { ResourcesViewerDialogComponent } from './resources-viewer-dialog.component';


@Component({
  selector: 'planet-resources-menu',
  template: `
    <button mat-raised-button [color]="color" class="margin-lr-10" [matMenuTriggerFor]="resourceList" (click)="buttonClick(resources)">
      <ng-content></ng-content>
    </button>
    <mat-menu #resourceList="matMenu">
      @for (resource of resources; track resource) {
        <button mat-menu-item
          [disabled]="!hasResourceFile(resource)"
          (click)="openResource(resource._id)">
          {{resource.title}}
        </button>
      }
    </mat-menu>
    `,
  imports: [MatButton, MatMenuTrigger, MatMenu, MatMenuItem]
})
export class ResourcesMenuComponent {

  @Input() resources: any[] = [];
  @Input() color = 'accent';
  @ViewChild(MatMenuTrigger) resourceButton: MatMenuTrigger;
  hasResourceFile = hasResourceFile;

  constructor(
    private dialog: MatDialog,
  ) {}

  resourceUrl(resource) {
    if (resource._attachments && Object.keys(resource._attachments)[0]) {
      const filename = resource.openWhichFile || Object.keys(resource._attachments)[0];
      return couchAttachmentUrl(environment.couchAddress, 'resources', resource._id, filename);
    }
  }

  openResource(resourceId) {
    this.dialog.open(ResourcesViewerDialogComponent, { data: { resourceId }, autoFocus: false });
  }

  buttonClick(resources) {
    if (resources.length === 1) {
      this.openResource(resources[0]._id);
      this.resourceButton.closeMenu();
    }
  }

}
