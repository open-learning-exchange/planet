import { Component, EventEmitter, Input, Output, ViewEncapsulation } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatChipListbox, MatChipOption } from '@angular/material/chips';
import { MatIcon } from '@angular/material/icon';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';

export interface AnswerFilter {
  question: number;
  choiceIds: string[];
}

export interface AnswerQuestion {
  index: number;
  title: string;
  choices: { id: string, text: string }[];
}

const noChoiceIds: string[] = [];

@Component({
  selector: 'planet-survey-answer-filters',
  templateUrl: './survey-answer-filters.component.html',
  styleUrls: [ './survey-answer-filters.component.scss' ],
  encapsulation: ViewEncapsulation.None,
  imports: [ MatButton, MatChipListbox, MatChipOption, MatIcon, MatIconButton, MatMenu, MatMenuItem, MatMenuTrigger ]
})
export class SurveyAnswerFiltersComponent {

  @Input() questions: AnswerQuestion[] = [];
  @Input() answers: AnswerFilter[] = [];
  @Output() answerChange = new EventEmitter<AnswerFilter>();
  addedQuestion: number | null = null;

  get rows() {
    return this.questions.filter(({ index }) => index === this.addedQuestion || this.choiceIds(index).length);
  }

  get questionsToAdd() {
    const rows = this.rows;
    return this.questions.filter(question => !rows.includes(question));
  }

  choiceIds(question: number) {
    return this.answers.find(answer => answer.question === question)?.choiceIds ?? noChoiceIds;
  }

  remove(question: number) {
    this.addedQuestion = this.addedQuestion === question ? null : this.addedQuestion;
    this.answerChange.emit({ question, choiceIds: [] });
  }

}
