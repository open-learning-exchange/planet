import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, NonNullableFormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButton } from '@angular/material/button';

import { CouchService } from '@shared/database/couchdb.service';
import { showFormErrors } from '@shared/tables/table.helpers';
import { UserService } from '@shared/auth/user.service';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { SubmitDirective } from '@shared/dialogs/submit.directive';

import { CustomValidators } from '../../validators/custom-validators';

interface ArchiveFormControls {
  description: FormControl<string>;
}

@Component({
  templateUrl: './users-archive.component.html',
  styles: [`
    :host {
      text-align: center;
    }

    .archive-form-container {
      display: flex;
      justify-content: center;
    }

    .warning-text {
      font-style: italic;
      margin: 1rem;
    }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    FormsModule, ReactiveFormsModule, MatFormField, MatLabel, PlanetMarkdownTextboxComponent, MatError,
    FormErrorMessagesComponent, MatCheckbox, MatButton, SubmitDirective
  ]
})
export class UsersArchiveComponent implements OnInit {
  readonly dbName = '_users';
  spinnerOn = true;
  user: any = {};
  confirmChoice = false;
  archiveForm: FormGroup<ArchiveFormControls>;

  constructor(
    private couchService: CouchService,
    private fb: NonNullableFormBuilder,
    private userService: UserService
  ) {}

  ngOnInit() {
    this.createForm();
    this.couchService.get(this.dbName + '/org.couchdb.user:' + this.userService.get().name)
      .subscribe((data) => {
        this.user = data;
      });
  }

  createForm() {
    this.archiveForm = this.fb.group({
      description: this.fb.control('', { validators: [ CustomValidators.requiredMarkdown ] })
    });
  }

  onSubmit() {
    if (this.archiveForm.valid) {
      this.archiveUser();
    } else {
      showFormErrors(this.archiveForm.controls);
    }
  }

  archiveUser() {
    const { description } = this.archiveForm.value;
    this.user = { ...this.user, isArchived: true, archiveReason: description };
    this.userService.updateUser(this.user).subscribe(
      () => {
        this.userService.setUserLogout();
        this.spinnerOn = false;
      },
      (err) => {
        console.log(err);
      }
    );
  }
}
