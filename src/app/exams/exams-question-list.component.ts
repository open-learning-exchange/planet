import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { ExamQuestion } from './exams.model';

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
      this.labels = this.questions.map(question => this.label(question.body));
    }
  }

  get answeredCount(): number {
    return this.answered.filter(Boolean).length;
  }

  // A body can open with a heading or instructions, so the question is its last block; the list numbers it itself
  private label(body: unknown): string {
    const html = this.markdownRenderService.render(typeof body === 'string' ? body : '');
    const blocks = Array.from(new DOMParser().parseFromString(html, 'text/html').body.children);
    const text = blocks.map(block => block.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).pop() || '';
    return text.replace(/^\d+[.)]\s+/, '');
  }
}
