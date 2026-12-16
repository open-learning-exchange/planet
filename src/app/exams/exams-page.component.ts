import { Component, Input } from '@angular/core';
import { DatePipe } from '@angular/common';

import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { appSourceLabel } from '@shared/android/app-source';
import { ExamQuestion } from './exams.model';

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
    const value = this.submission.answers[index]?.value;
    // myPlanet saves some choices as their text alone
    const text = (option: any) => option !== null && typeof option === 'object' ? option.text : option;
    return Array.isArray(value) ? value.map(text).join(', ') : text(value);
  }
}
