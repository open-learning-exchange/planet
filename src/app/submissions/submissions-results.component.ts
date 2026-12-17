import { Component, ElementRef, Input, OnChanges } from '@angular/core';

import { PlanetChartComponent } from '@shared/charts/planet-chart.component';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { questionLabel } from '../exams/exams.utils';
import { aggregateSurvey, isChartable } from './survey-aggregates';
import { SurveyChart, questionChart } from './survey-charts';

interface QuestionChart extends SurveyChart {
  index: number;
  title: string;
  body: string;
  isMultiSelect: boolean;
}

@Component({
  selector: 'planet-submissions-results',
  templateUrl: './submissions-results.component.html',
  styleUrls: [ './submissions-results.component.scss' ],
  imports: [ PlanetChartComponent, PlanetMarkdownComponent, PlanetLoadingSpinnerComponent ]
})
export class SubmissionsResultsComponent implements OnChanges {

  @Input() survey: any;
  @Input() submissions: any[] = [];
  questionCharts: QuestionChart[] = [];

  constructor(
    private elementRef: ElementRef<HTMLElement>,
    private markdownRenderService: MarkdownRenderService
  ) {}

  ngOnChanges() {
    const questions = this.survey?.questions || [];
    this.questionCharts = aggregateSurvey(questions, this.submissions).questions.filter(isChartable).map(aggregate => ({
      ...questionChart(aggregate, this.submissions.length),
      index: aggregate.index,
      title: `${aggregate.index + 1}: ${questionLabel(this.markdownRenderService, questions[aggregate.index].body)}`,
      body: questions[aggregate.index].body,
      isMultiSelect: aggregate.type === 'selectMultiple'
    }));
  }

  showQuestion(index: number) {
    this.elementRef.nativeElement.querySelector(`#survey-question-card-${index + 1}`).scrollIntoView();
  }

}
