import { Component, OnInit, Input, Output, EventEmitter, HostListener, ViewChild } from '@angular/core';
import {
  FormControl, FormGroup, FormGroupDirective, NonNullableFormBuilder, Validators, FormsModule, ReactiveFormsModule
} from '@angular/forms';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { Observable, of, forkJoin, combineLatest, race, interval, from } from 'rxjs';
import { switchMap, first, debounce, map, startWith, tap } from 'rxjs/operators';
import { NgClass, AsyncPipe } from '@angular/common';
import { MatToolbar } from '@angular/material/toolbar';
import { MatIconAnchor, MatIconButton, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatError } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatSelect } from '@angular/material/select';
import { MatOption, MatAutocompleteTrigger, MatAutocomplete } from '@angular/material/autocomplete';
import { MatTooltip } from '@angular/material/tooltip';
import { MatCheckbox } from '@angular/material/checkbox';
import {
  MatExpansionPanel, MatExpansionPanelHeader, MatExpansionPanelTitle, MatExpansionPanelDescription
} from '@angular/material/expansion';

import { AttachmentInputState, ExistingAttachment, FileUploadComponent } from '@shared/forms/file-upload.component';
import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { StateService } from '@shared/state.service';
import { languages } from '@shared/language/languages';
import {
  deepEqual, normalizedContentType, normalizeImage, safeAttachmentName, UNPROCESSABLE_IMAGE_ERROR, withImageAttachment
} from '@shared/utils';
import { coverUrl } from '@shared/ui/cover';
import { CanComponentDeactivate } from '@shared/unsaved-changes/unsaved-changes.guard';
import { warningMsg } from '@shared/unsaved-changes/unsaved-changes-prompt.component';
import { FormErrorMessagesComponent } from '@shared/forms/form-error-messages.component';
import { PlanetMarkdownTextboxComponent } from '@shared/markdown/planet-markdown-textbox.component';
import { PlanetTagInputComponent } from '@shared/forms/tags/planet-tag-input.component';
import { SubmitDirective } from '@shared/dialogs/submit.directive';
import { UploadService } from '@shared/uploads/upload.service';

import * as constants from './resources.constants';
import { ValidatorService } from '../validators/validator.service';
import { CustomValidators } from '../validators/custom-validators';
import { ResourcesService } from './resources.service';
import { loadZipFile, unzipFiles, zipFileNames } from './resources-zip.utils';
import { resourceFileNames } from './resources.utils';

type DatePlaceholderType = CouchService['datePlaceholder'];

interface ResourceFormModel {
  title: FormControl<string>;
  author: FormControl<string>;
  year: FormControl<number | string | null>;
  description: FormControl<string>;
  language: FormControl<string>;
  publisher: FormControl<string>;
  linkToLicense: FormControl<string>;
  subject: FormControl<string[]>;
  level: FormControl<string[]>;
  openWith: FormControl<string>;
  resourceFor: FormControl<string[]>;
  medium: FormControl<string>;
  resourceType: FormControl<string>;
  addedBy: FormControl<string>;
  openWhichFile: FormControl<string>;
  isDownloadable: FormControl<boolean>;
  sourcePlanet: FormControl<string>;
  resideOn: FormControl<string>;
  createdDate: FormControl<number | DatePlaceholderType>;
  updatedDate: FormControl<number | DatePlaceholderType>;
  private: FormControl<boolean>;
}

@Component({
  selector: 'planet-resources-add',
  templateUrl: './resources-add.component.html',
  styleUrls: ['./resources-add.scss'],
  imports: [
    MatToolbar,
    MatIconAnchor,
    RouterLink,
    MatIcon,
    NgClass,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatError,
    FormErrorMessagesComponent,
    PlanetMarkdownTextboxComponent,
    PlanetTagInputComponent,
    MatSelect,
    MatOption,
    MatAutocompleteTrigger,
    MatAutocomplete,
    FileUploadComponent,
    MatIconButton,
    MatTooltip,
    MatCheckbox,
    MatButton,
    SubmitDirective,
    AsyncPipe,
    MatExpansionPanel,
    MatExpansionPanelHeader,
    MatExpansionPanelTitle,
    MatExpansionPanelDescription
  ]
})

export class ResourcesAddComponent implements OnInit, CanComponentDeactivate {
  constants = constants;
  file: any;
  attachedZipFiles: string[] = [];
  filteredZipFiles: Observable<string[]>;
  resourceForm!: FormGroup<ResourceFormModel>;
  readonly dbName = 'resources';
  currentUsername = '';
  pageType: string | null = null;
  showDownloadCheckbox = false;
  disableDelete = true;
  resourceFilename = '';
  languages = languages;
  tags = this.fb.control<string[]>([]);
  #existingResource: any = {};
  get existingResource(): any {
    return this.#existingResource;
  }
  @Input() set existingResource(resource) {
    this.#existingResource = resource;
    if (this.resourceForm) {
      this.setFormValues(resource);
    }
  }
  @Input() isDialog = false;
  @Input() privateFor: any;
  @Output() afterSubmit = new EventEmitter<any>();
  @Output() submitFailed = new EventEmitter<void>();
  attachmentMarkedForDeletion = false;
  existingCoverAttachments: ExistingAttachment[] = [];
  private coverState: AttachmentInputState = { retained: [], removed: [], added: [] };
  hasUnsavedChanges = false;
  submitAttempted = false;
  sectionsExpanded = { details: true, file: false, classification: false, attribution: false };
  private initialState = '';
  @ViewChild('fileUpload') fileUpload!: FileUploadComponent;
  @ViewChild(FormGroupDirective) formDirective!: FormGroupDirective;
  @ViewChild(SubmitDirective) submitDirective?: SubmitDirective;
  private readonly newResourceId = this.couchService.randomId();

  get detailsInvalid(): boolean {
    return this.resourceForm.controls.title.invalid ||
      this.resourceForm.controls.description.invalid ||
      this.resourceForm.controls.year.invalid;
  }

  get fileInvalid(): boolean {
    return !!this.resourceForm.errors?.fileTooBig || this.resourceForm.controls.openWhichFile.invalid;
  }

  get classificationInvalid(): boolean {
    return this.resourceForm.controls.subject.invalid || this.resourceForm.controls.level.invalid;
  }

  constructor(
    private router: Router,
    private fb: NonNullableFormBuilder,
    private couchService: CouchService,
    private validatorService: ValidatorService,
    private userService: UserService,
    private planetMessageService: PlanetMessageService,
    private route: ActivatedRoute,
    private stateService: StateService,
    private resourcesService: ResourcesService,
    private uploadService: UploadService
  ) {
    Object.assign(this, constants);
  }

  ngOnInit() {
    this.currentUsername = this.userService.get().name;
    this.createForm();
    this.resourceForm.setValidators(() => {
      if (this.file && this.file.size / 1024 / 1024 > 512) {
        return { fileTooBig: true };
      } else {
        return null;
      }
    });
    this.resourcesService.requestResourcesUpdate(false, false);
    if (!this.isDialog && this.route.snapshot.url[0].path === 'update') {
      this.resourcesService.resourcesListener(false).pipe(first())
        .subscribe((resources: any[]) => {
          this.pageType = 'Edit';
          const resource = resources.find(r => r._id === this.route.snapshot.paramMap.get('id'));
          this.existingResource = resource;
        }, (error) => {
          console.log(error);
        });
    } else {
      this.pageType = 'Add';
    }

    this.filteredZipFiles = this.resourceForm.controls.openWhichFile.valueChanges
      .pipe(
        startWith(''),
        map(value => this.filter(value))
      );
    this.onFormChanges();
    this.captureInitialState();
  }

  createForm() {
    this.resourceForm = this.fb.group<ResourceFormModel>({
      title: this.fb.control('', {
        validators: CustomValidators.required,
        asyncValidators: [
          // an arrow function is for lexically binding 'this' otherwise 'this' would be undefined
          (ac) => this.validatorService.checkUniqueResourceTitle$(ac, this.existingResource._id || this.newResourceId, this.privateFor)
        ]
      }),
      author: this.fb.control(''),
      year: this.fb.control<number | string | null>('', {
        validators: [ CustomValidators.integerValidator, Validators.min(0) ]
      }),
      description: this.fb.control('', { validators: CustomValidators.required }),
      language: this.fb.control(''),
      publisher: this.fb.control(''),
      linkToLicense: this.fb.control(''),
      subject: this.fb.control<string[]>([], { validators: Validators.required }),
      level: this.fb.control<string[]>([], { validators: Validators.required }),
      openWith: this.fb.control(''),
      resourceFor: this.fb.control<string[]>([]),
      medium: this.fb.control(''),
      resourceType: this.fb.control(''),
      addedBy: this.fb.control(this.currentUsername),
      openWhichFile: this.fb.control({ value: '', disabled: true }, {
        validators: (ac) => CustomValidators.fileMatch(ac, this.attachedZipFiles)
      }),
      isDownloadable: this.fb.control(false),
      sourcePlanet: this.fb.control(this.stateService.configuration.code),
      resideOn: this.fb.control(this.stateService.configuration.code),
      createdDate: this.fb.control<number | DatePlaceholderType>(this.couchService.datePlaceholder),
      updatedDate: this.fb.control<number | DatePlaceholderType>(this.couchService.datePlaceholder),
      private: this.fb.control(this.privateFor !== undefined)
    });
    if (this.existingResource.doc) {
      this.setFormValues(this.existingResource);
    }
  }

  setFormValues(resource: any) {
    this.privateFor = resource.doc.privateFor;
    const fileNames = resourceFileNames(resource.doc);
    this.showDownloadCheckbox = fileNames.length > 0;
    this.disableDelete = fileNames.length === 0;
    this.resourceFilename = fileNames.join(', ');
    if (fileNames.length > 1) {
      this.resourceForm.controls.openWhichFile.enable();
      this.attachedZipFiles = fileNames;
    }
    const doc = resource.doc || {};
    this.setExistingCover(doc);
    this.resourceForm.patchValue({
      ...doc,
      title: doc.title ?? '',
      author: doc.author ?? '',
      year: doc.year ?? '',
      description: doc.description ?? '',
      language: doc.language ?? '',
      publisher: doc.publisher ?? '',
      linkToLicense: doc.linkToLicense ?? '',
      subject: doc.subject ?? [],
      level: doc.level ?? [],
      openWith: doc.openWith ?? '',
      resourceFor: doc.resourceFor ?? [],
      medium: doc.medium ?? '',
      resourceType: doc.resourceType ?? '',
      addedBy: doc.addedBy ?? this.currentUsername,
      openWhichFile: doc.openWhichFile ?? '',
      isDownloadable: doc.isDownloadable ?? false,
      sourcePlanet: doc.sourcePlanet ?? this.stateService.configuration.code,
      resideOn: doc.resideOn ?? this.stateService.configuration.code,
      createdDate: doc.createdDate ?? this.couchService.datePlaceholder,
      updatedDate: doc.updatedDate ?? this.couchService.datePlaceholder,
      private: doc.private ?? this.privateFor !== undefined
    });
    this.tags.setValue(resource.tags.map((tag: any) => tag._id));
    this.captureInitialState();
  }

  private filter(value: string): string[] {
    const filterValue = value.toLowerCase();

    return this.attachedZipFiles.filter(option => option.toLowerCase().includes(filterValue));
  }

  private singleAttachment(file, mediaType) {
    const resource = {
      filename: safeAttachmentName(file.name),
      mediaType,
      _attachments: {}
    };
    return of({ resource, files: { [resource.filename]: file } });
  }

  onSubmit() {
    if (this.existingResource._id && this.uploadService.isPending(this.existingResource._id)) {
      this.submitDirective?.closeSpinner();
      this.submitFailed.emit();
      this.planetMessageService.showAlert($localize`This resource is still uploading. Save your changes once it finishes`);
      return;
    }
    if (!this.resourceForm.valid) {
      this.submitFailed.emit();
      this.submitAttempted = true;
      if (this.detailsInvalid) {
        this.sectionsExpanded.details = true;
      }
      if (this.fileInvalid) {
        this.sectionsExpanded.file = true;
      }
      if (this.classificationInvalid) {
        this.sectionsExpanded.classification = true;
      }
      return;
    }
    const fileObs: Observable<any> = this.createFileObs();
    fileObs.subscribe(({ resource, files }) => {
      const { _id, _rev } = this.existingResource;
      // If we are removing the attachment, only keep id and rev from existing resource.  Otherwise use all props
      const existingData = this.attachmentMarkedForDeletion ? { _id, _rev } : this.existingResource.doc;
      // Start with a new object so this.resourceForm.value does not change
      const newResource = Object.assign({ _id: this.newResourceId }, existingData, this.resourceForm.value, resource);
      const message = (this.pageType === 'Edit' ? $localize`Edited resource: ` : $localize`Added resource: `) + newResource.title;
      const currentTags = (this.existingResource.tags || []).map(tag => tag._id);
      const fileNames = Object.keys(files);
      const coverChanged = this.coverState.added.length > 0 || this.coverState.removed.length > 0;
      if (fileNames.length) {
        from(this.withCover(newResource, fileNames)).subscribe((resourceDoc) => {
          this.uploadService.start({
            docId: newResource._id,
            label: newResource.title,
            link: `/resources/view/${newResource._id}`,
            bytes: Object.values<File>(files).reduce((total, file) => total + file.size, 0),
            save: (onProgress) => this.updateResource(resourceDoc, files, onProgress).pipe(
              tap(() => this.planetMessageService.showMessage(message))
            )
          });
          // Course steps store this doc, so it goes back without the cover's inlined image data
          this.afterResourceUpdate($localize`Uploading: ${newResource.title}`, newResource);
        }, (err) => this.saveFailed(err));
      } else if (JSON.stringify(existingData) !== JSON.stringify(newResource) || !deepEqual(currentTags, this.tags.value) || coverChanged) {
        from(this.withCover(newResource, fileNames)).pipe(
          switchMap(resourceDoc => this.updateResource(resourceDoc, files))
        ).subscribe(
          (resourceRes) => this.afterResourceUpdate(message, resourceRes),
          (err) => this.saveFailed(err)
        );
      } else {
        this.afterResourceUpdate(message);
      }
    }, () => this.saveFailed());
  }

  private saveFailed(err?: any) {
    this.submitDirective?.closeSpinner();
    this.submitFailed.emit();
    this.planetMessageService.showAlert(err?.message === UNPROCESSABLE_IMAGE_ERROR ?
      $localize`Cover image could not be processed. Please choose a JPEG or PNG image.` :
      $localize`There was an error with this resource`
    );
  }

  setExistingCover(doc: any) {
    const attachment = doc._attachments?.[doc.coverFileName];
    this.existingCoverAttachments = attachment ? [ {
      name: doc.coverFileName,
      contentType: attachment.content_type,
      url: coverUrl(this.dbName, doc),
      size: attachment.length
    } ] : [];
    this.coverState = { retained: [ ...this.existingCoverAttachments ], removed: [], added: [] };
  }

  onCoverStateChange(state: AttachmentInputState) {
    this.coverState = state;
    this.hasUnsavedChanges = JSON.stringify(this.getNormalizedState()) !== this.initialState;
  }

  // Replacing or removing the file rebuilds _attachments, so the saved cover's stub is carried over
  private async withCover(resource: any, newFileNames: string[]) {
    const existing = this.existingResource.doc;
    const stub = existing?._attachments?.[existing.coverFileName];
    const cover = stub ? { [existing.coverFileName]: stub } : {};
    const doc = await withImageAttachment(
      { ...resource, coverFileName: Object.keys(cover)[0], _attachments: { ...resource._attachments, ...cover } },
      'coverFileName',
      this.coverState,
      (file, usedNames) => normalizeImage(file, { usedNames }).then(image => image && { ...image, fileName: `cover/${image.fileName}` })
    );
    const fileNames = [ ...resourceFileNames(doc), ...newFileNames ];
    // Older Planets open openWhichFile, or else the first attachment, which can be the cover
    return fileNames.length === 1 ? { ...doc, openWhichFile: fileNames[0] } : doc;
  }

  createFileObs() {
    const mediaType = this.file && this.resourcesService.simpleMediaType(normalizedContentType(this.file));
    if (!mediaType) {
      return of({ resource: {}, files: {} });
    }
    switch (mediaType) {
      case 'zip':
        return this.zipObs(this.file);
      default:
        return this.singleAttachment(this.file, mediaType);
    }
  }

  updateResource(resourceInfo, files, onProgress?) {
    return this.resourcesService.updateResource(
      { ...resourceInfo, updatedDate: this.couchService.datePlaceholder, privateFor: resourceInfo.private ? this.privateFor : undefined },
      files,
      { newTags: this.tags.value, existingTags: this.existingResource.tags },
      onProgress
    ).pipe(
      switchMap(([ res ]) => forkJoin([
        this.couchService.get(`resources/${res.id}`),
        resourceInfo._rev ? of({}) : this.resourcesService.sendResourceNotification()
      ])),
      switchMap(([ resource, notifications ]) => of(resource))
    );
  }

  afterResourceUpdate(message, resourceRes?) {
    this.hasUnsavedChanges = false;
    this.captureInitialState();

    if (this.isDialog) {
      this.afterSubmit.next({ doc: resourceRes });
    } else {
      this.router.navigate([ '/resources' ]);
    }
    this.planetMessageService.showMessage(message);
  }

  markAttachmentForDeletion() {
    this.attachmentMarkedForDeletion = true;
    this.resourceFilename = '';
    this.disableDelete = true;
    this.showDownloadCheckbox = false;
    this.resourceForm.patchValue({ isDownloadable: false });
    this.hasUnsavedChanges = true;
  }

  zipObs(zipFile) {
    return from(unzipFiles(zipFile)).pipe(map((files) => ({ resource: { filename: '', mediaType: 'HTML', _attachments: {} }, files })));
  }

  cancel() {
    this.router.navigate([ '/resources' ]);
  }

  private disableOpenWhichFile() {
    this.resourceForm.controls.openWhichFile.setValue('');
    this.resourceForm.controls.openWhichFile.disable();
    this.attachedZipFiles = [];
  }

  removeNewFile() {
    this.file = null;
    this.fileUpload?.clear();
    this.disableOpenWhichFile();
    this.showDownloadCheckbox = !!this.resourceFilename;
    this.resourceForm.updateValueAndValidity();
    this.hasUnsavedChanges = true;
  }

  onFileSelected(file: File) {
    this.file = file;
    this.showDownloadCheckbox = true;
    this.resourceForm.updateValueAndValidity();

    if (this.resourcesService.simpleMediaType(normalizedContentType(this.file)) !== 'zip') {
      this.disableOpenWhichFile();
      return;
    }

    this.resourceForm.controls.openWhichFile.enable();
    loadZipFile(this.file)
      .then((data) => {
        this.attachedZipFiles = zipFileNames(data);
        this.resourceForm.controls.openWhichFile.updateValueAndValidity();
      })
      .catch(err => {
        console.log('error', err.message);
      });
  }

  private getNormalizedState(): any {
    const formValue = this.resourceForm.value;
    return {
      title: formValue.title || '',
      description: formValue.description || '',
      language: formValue.language || '',
      publisher: formValue.publisher || '',
      linkToLicense: formValue.linkToLicense || '',
      subject: formValue.subject || [],
      level: formValue.level || [],
      openWith: formValue.openWith || '',
      resourceFor: formValue.resourceFor || [],
      medium: formValue.medium || '',
      resourceType: formValue.resourceType || '',
      author: formValue.author || '',
      year: formValue.year ?? '',
      tags: this.tags.value || [],
      attachment: this.file
        ? { name: this.file.name, size: this.file.size, type: this.file.type }
        : null,
      attachmentMarkedForDeletion: this.attachmentMarkedForDeletion,
      cover: { added: this.coverState.added.map(({ safeName }) => safeName), removed: this.coverState.removed.map(({ name }) => name) }
    };
  }

  private captureInitialState() {
    this.initialState = JSON.stringify(this.getNormalizedState());
  }

  onFormChanges() {
    combineLatest([
      this.resourceForm.valueChanges,
      this.tags.valueChanges
    ])
      .pipe(debounce(() => race(interval(200), of(true))))
      .subscribe(() => {
        const currentState = JSON.stringify(this.getNormalizedState());
        this.hasUnsavedChanges = currentState !== this.initialState;
      });
  }

  @HostListener('window:beforeunload', [ '$event' ])
  unloadNotification($event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges) {
      $event.returnValue = warningMsg;
    }
  }

  canDeactivate(): boolean {
    return !this.hasUnsavedChanges;
  }
}
