/*
 * Material dialog for confirming action or prompting user with information
 * showMainParagraph - Optional, defaults to true. Boolean which toggles the longer main message.
 * type,
 * changeType,
 * amount - Required if showMainParagraph.  Sets the text of the main message on the modal.  See HTML for options.
 * cancelable - Optional. Shows/hides the cancel button.
 * message - Optional.  Error message that is displayed when value is truthy.
 * extraMessage - Optional.  Additional message shown below the main message.  Accepts HTML.
 * extraMessageType - Optional, defaults to 'body'.  Semantic role of extraMessage.  Use 'body' when it
 *  carries the dialog's primary question, warning, or instructions (i.e. with showMainParagraph false),
 *  and 'supplementary' for supporting notes, consequences, agreements, and metadata, which render in
 *  smaller italic text so they read as secondary to the primary message.
 * displayName - Optional. If deleteItem does not have a 'name' property, set this to
 *  display to the user what is being deleted.
 * okClick - Optional.  { request, onNext, onError } run when user clicks OK.  Defaults to closing
 *  the dialog with true, or false if the request errors.
 */
import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef, MatDialogContent, MatDialogActions, MatDialogClose } from '@angular/material/dialog';
import { timer, throwError, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { DatePipe } from '@angular/common';
import { MatButton } from '@angular/material/button';

import { LabelComponent } from '@shared/ui/label.component';
import { TruncateTextPipe } from '@shared/text/truncate-text.pipe';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';

import { SubmitDirective } from './submit.directive';

@Component({
  templateUrl: './dialogs-prompt.component.html',
  styles: [`
    .break-word {
      word-wrap: break-word;
      white-space: normal;
      word-break: break-word;
    }
    .enterprise-rules {
      margin-top: 12px;
    }
    .extra-message-supplementary {
      font-size: 0.875rem;
      font-style: italic;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    CdkScrollable,
    MatDialogContent,
    LabelComponent,
    MatDialogActions,
    MatButton,
    MatDialogClose,
    SubmitDirective,
    DatePipe,
    TruncateTextPipe,
    PlanetMarkdownComponent
  ]
})
export class DialogsPromptComponent {

  message = '';
  showMainParagraph: boolean;
  cancelable: boolean;
  spinnerOn: boolean;
  labels: string[];
  isDateUtc = false;
  extraMessageType: 'body' | 'supplementary';

  constructor(
    public dialogRef: MatDialogRef<DialogsPromptComponent>,
    @Inject(MAT_DIALOG_DATA) public data: any
  ) {
    // Support dialogs created before the amount field was added
    this.data.amount = this.setDefault(this.data.amount, 'single');
    this.showMainParagraph = this.setDefault(this.data.showMainParagraph, true);
    this.cancelable = this.setDefault(this.data.cancelable, true);
    this.data.okClick = this.setDefault(this.data.okClick, {
      request: of(true),
      onNext: () => this.dialogRef.close(true),
      onError: () => this.dialogRef.close(false)
    });
    this.spinnerOn = this.setDefault(this.data.spinnerOn, true);
    this.labels = this.data.showLabels;
    this.isDateUtc = this.data.isDateUtc;
    this.extraMessageType = this.setDefault(this.data.extraMessageType, 'body');
  }

  ok() {
    this.data.okClick.request.pipe(catchError((error) => {
      this.spinnerOn = false;
      // Timer is used to wait for ngOnChanges to close spinner in SubmitDirective
      return timer(100).pipe(switchMap(() => throwError(error)));
    })).subscribe(
      this.data.okClick.onNext,
      (err) => {
        this.spinnerOn = this.setDefault(this.data.spinnerOn, true);
        this.data.okClick.onError(err);
      }
    );
  }

  close() {
    this.dialogRef.close();
  }

  setDefault(value, dfault) {
    return value === undefined ? dfault : value;
  }

}
