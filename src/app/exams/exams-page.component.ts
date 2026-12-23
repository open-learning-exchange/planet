import { Component, Input } from '@angular/core';
import { DatePipe } from '@angular/common';

import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { appSourceLabel } from '@shared/android/app-source';
import { ExamQuestion } from './exams.model';
import { answerText } from './exams-take/exam-answer.helpers';

@Component({
  selector: 'planet-exams-page',
  templateUrl: './exams-page.component.html',
  styleUrls: [ './exams-page.component.scss' ],
  imports: [ DatePipe, PlanetMarkdownComponent ]
})
export class ExamsPageComponent {
  @Input() submission: any;
  @Input() submittedBy = '';
  readonly unknown = $localize`Unknown`;

  get questions(): ExamQuestion[] {
    return this.submission.parent.questions;
  }

  get source() {
    return appSourceLabel(this.submission);
  }

  answerText(index: number): string {
    return answerText(this.submission.answers[index]?.value);
  }
}
