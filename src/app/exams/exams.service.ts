import { Injectable } from '@angular/core';
import { AbstractControl, FormArray, FormControl, FormGroup, NonNullableFormBuilder, Validators } from '@angular/forms';
import { Observable } from 'rxjs';

import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { ValueWithImages } from '@shared/markdown/planet-markdown-textbox.component';

import { CustomValidators } from '../validators/custom-validators';

export interface QuestionChoice {
  text: string;
  id: string;
}
export interface QuestionValue {
  body: string | ValueWithImages;
  type: string;
  correctChoice: string | string[];
  marks: number;
  choices: QuestionChoice[];
  hasOtherOption: boolean;
  scaleMax: number;
  scaleLabels: string[];
}

export type QuestionChoiceFormGroup = FormGroup<{
  text: FormControl<string>;
  id: FormControl<string>;
}>;

export type QuestionFormGroup = FormGroup<{
  body: FormControl<string | ValueWithImages>;
  type: FormControl<string>;
  correctChoice: FormControl<string | string[]>;
  marks: FormControl<number>;
  choices: FormArray<QuestionChoiceFormGroup>;
  hasOtherOption: FormControl<boolean>;
  scaleMax: FormControl<number>;
  scaleLabels: FormArray<FormControl<string>>;
}>;

export const ratingScaleMax = 9;

export const markdownText = (value: string | ValueWithImages) => typeof value === 'string' ? value : value.text;

@Injectable({
  providedIn: 'root'
})
export class ExamsService {
  readonly dbName = 'exams';

  constructor(
    private fb: NonNullableFormBuilder,
    private couchService: CouchService,
    private userService: UserService,
    private stateService: StateService
  ) {}

  newQuestionForm(requireCorrect: boolean, initialValue?: Partial<QuestionValue>): QuestionFormGroup {
    const choices = (initialValue && initialValue.choices) || [];
    const formGroup = this.fb.group({
      body: this.fb.control<string | ValueWithImages>('', { validators: [ CustomValidators.requiredMarkdown ] }),
      type: this.fb.control('input'),
      correctChoice: this.fb.control<string | string[]>('', { validators: [ CustomValidators.choiceSelected(requireCorrect) ] }),
      marks: this.fb.control(1, { validators: [ CustomValidators.positiveNumberValidator ] }),
      choices: this.fb.array<QuestionChoiceFormGroup>(
        choices.length === 0 ? [] : choices.map(choice => this.newQuestionChoice(choice.id ?? '', choice))
      ),
      hasOtherOption: this.fb.control(false),
      scaleMax: this.fb.control(ratingScaleMax),
      scaleLabels: this.fb.array(Array.from({ length: ratingScaleMax }, () => this.fb.control('')))
    }, { validators: this.choiceRequiredValidator.bind(this) });

    return this.setInitalFormValue(formGroup, initialValue);
  }

  choiceRequiredValidator(ac: QuestionFormGroup) {
    const questionType = ac.controls.type.value;
    return questionType === 'select' || questionType === 'selectMultiple' ?
      Validators.required(ac.controls.choices) && { noChoices: true } :
      null;
  }

  newQuestionChoice(newId: string, initialValue?: Partial<QuestionChoice>): QuestionChoiceFormGroup {
    return this.setInitalFormValue(this.fb.group({
      text: this.fb.control('', { validators: [ CustomValidators.required ] }),
      id: this.fb.control(newId)
    }), initialValue);
  }

  setInitalFormValue(formGroup: QuestionFormGroup, initialValue?: Partial<QuestionValue>): QuestionFormGroup;
  setInitalFormValue(formGroup: QuestionChoiceFormGroup, initialValue?: Partial<QuestionChoice>): QuestionChoiceFormGroup;
  setInitalFormValue(
    formGroup: QuestionFormGroup | QuestionChoiceFormGroup,
    initialValue?: Partial<QuestionValue> | Partial<QuestionChoice>
  ) {
    if (initialValue !== undefined) {
      formGroup.patchValue(initialValue);
    }
    return formGroup;
  }

  updateQuestion(question: QuestionFormGroup, newQuestion: QuestionFormGroup) {
    const { choices: newChoices, body, ...fields }: QuestionValue = newQuestion.getRawValue();
    const choices = question.controls.choices;
    this.removeChoices(choices, newChoices);
    question.patchValue({ ...fields, body: markdownText(body) });
    const currentChoices = choices.controls;
    newChoices.forEach((choice: QuestionChoice) => {
      const index = currentChoices.findIndex(c => c.controls.id.value === choice.id);
      const newChoice = this.newQuestionChoice(choice.id, choice);
      if (index > -1) {
        choices.at(index).setValue(newChoice.getRawValue());
      } else {
        choices.push(newChoice);
      }
    });
  }

  removeChoices(oldChoices: FormArray<QuestionChoiceFormGroup>, newChoices: QuestionChoice[]) {
    const oldChoiceValues = oldChoices.getRawValue();
    for (let i = oldChoices.length - 1; i > -1; i--) {
      const oldChoice = oldChoiceValues[i];
      if (newChoices.findIndex((choice) => oldChoice.id === choice.id) === -1) {
        oldChoices.removeAt(i);
      }
    }
  }

  checkValidFormComponent<T extends { [K in keyof T]: AbstractControl }>(
    formField: FormGroup<T> | FormArray,
    asTouched = true
  ) {
    Object.values(formField.controls).forEach(control => {
      if (asTouched) {
        control.markAsTouched({ onlySelf: true });
      } else {
        control.markAsUntouched({ onlySelf: true });
      }
      if ((control instanceof FormGroup) || (control instanceof FormArray)) {
        this.checkValidFormComponent(control, asTouched);
      }
    });
  }

  createExamDocument(examData: any): Observable<any> {
    const date = this.couchService.datePlaceholder;
    const examDocument = {
      createdDate: date,
      createdBy: this.userService.get().name,
      sourcePlanet: this.stateService.configuration.code,
      ...examData,
      updatedDate: date
    };
    return this.couchService.updateDocument(this.dbName, examDocument);
  }
}
