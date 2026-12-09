import { Component, EventEmitter, Input, Output } from '@angular/core';
import { MatIcon } from '@angular/material/icon';

import { ExamQuestion } from './exams.model';

// A body often opens with a heading and ends on the question, and the list numbers questions itself
export const questionLabel = (body: string) => (typeof body === 'string' ? body : '').trim().split('\n').pop()
  .replace(/^[#>\s]+/, '').replace(/^\d+[.)]\s+/, '').replace(/\*\*|__|`/g, '').trim();

@Component({
  selector: 'planet-exams-question-list',
  templateUrl: './exams-question-list.component.html',
  styleUrls: [ './exams-question-list.component.scss' ],
  imports: [ MatIcon ]
})
export class ExamsQuestionListComponent {
  @Input() questions: ExamQuestion[] = [];
  @Input() answered: boolean[] = [];
  @Input() current = -1;
  @Input() lastPickable = Infinity;
  @Input() grading = false;
  @Output() selected = new EventEmitter<number>();

  get answeredCount(): number {
    return this.answered.filter(Boolean).length;
  }

  label(question: ExamQuestion): string {
    return questionLabel(question.body);
  }
}
