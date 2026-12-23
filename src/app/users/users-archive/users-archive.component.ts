import { Component, OnInit } from '@angular/core';
import { FormControl, FormGroup, NonNullableFormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatButton } from '@angular/material/button';

import { CouchService } from '@shared/database/couchdb.service';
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
    this.userService.findUserDoc(this.userService.get().name)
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
    }
  }

  archiveUser() {
    const { description } = this.archiveForm.value;
    // Without the password fields CouchDB refuses every login and ends open sessions; an admin's password reset reactivates
    const { derived_key, iterations, password_scheme, salt, ...user } = this.user;
    this.couchService.put(`${this.dbName}/${user._id}`, { ...user, isArchived: true, archiveReason: description }).subscribe(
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
