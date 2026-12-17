import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { ExamQuestion } from './exams.model';
import { questionLabel } from './exams.utils';

@Component({
  selector: 'planet-exams-question-list',
  templateUrl: './exams-question-list.component.html',
  styleUrls: [ './exams-question-list.component.scss' ],
  imports: [ MatIcon ]
})
export class ExamsQuestionListComponent implements OnChanges {
  @Input() questions: ExamQuestion[] = [];
  @Input() answered: boolean[] = [];
  @Input() current = -1;
  @Input() lastPickable = Infinity;
  @Input() grading = false;
  @Output() selected = new EventEmitter<number>();
  labels: string[] = [];

  constructor(private markdownRenderService: MarkdownRenderService) {}

  ngOnChanges(changes: SimpleChanges) {
    if (changes.questions) {
      this.labels = this.questions.map(question => questionLabel(this.markdownRenderService, question.body));
    }
  }

  get answeredCount(): number {
    return this.answered.filter(Boolean).length;
  }
}
