import { Component, Inject, ViewChild, AfterContentChecked, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogTitle, MatDialogContent, MatDialogActions, MatDialogClose } from '@angular/material/dialog';
import { UsersProfileComponent } from './users-profile.component';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatButton } from '@angular/material/button';

import { RouterLink } from '@angular/router';

@Component({
  template: `
    <div mat-dialog-title>
      <span i18n>Member Profile</span>
    </div>
    <mat-dialog-content>
      <planet-users-profile [isDialog]="true" [userName]="name" [planetCode]="planetCode"></planet-users-profile>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-raised-button mat-dialog-close i18n>Close</button>
      @if (editable) {
        <button color="primary" (click)="closeDialog()" routerLink="/users/profile/{{usersProfileComponent.urlName}}"
          mat-raised-button mat-dialog-close i18n>
        View full profile
      </button>
      }
    </mat-dialog-actions>
    `,
  styles: [`
    mat-dialog-content {
      max-height: none;
      scrollbar-gutter: stable;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    MatDialogTitle,
    CdkScrollable,
    MatDialogContent,
    UsersProfileComponent,
    MatDialogActions,
    MatButton,
    MatDialogClose,
    RouterLink
  ]
})
export class UserProfileDialogComponent implements AfterContentChecked {

  @ViewChild(UsersProfileComponent) usersProfileComponent: UsersProfileComponent;
  name: string;
  planetCode: string;
  editable = false;
  dialogRef: any;

  constructor(@Inject(MAT_DIALOG_DATA) public data: any) {
    this.name = data.member.name;
    this.planetCode = data.member.userPlanetCode;
    this.dialogRef = data.dialogRef;
  }

  ngAfterContentChecked() {
    this.editable = this.usersProfileComponent && this.usersProfileComponent.editable;
  }

  closeDialog() {
    if (this.dialogRef) {
      this.dialogRef.close();
    }
  }

}
