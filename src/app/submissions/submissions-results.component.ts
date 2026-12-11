import { Component, ElementRef, Input, OnChanges } from '@angular/core';
import type { ChartDataset, ChartOptions } from 'chart.js';

import { chartColors } from '@shared/charts/chart.utils';
import { PlanetChartComponent, PlanetChartType } from '@shared/charts/planet-chart.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { ChoiceAggregate, RatingAggregate, aggregateSurvey, chartLabels, isChartable, percent } from './survey-aggregates';

interface QuestionChart {
  index: number;
  body: string;
  type: PlanetChartType;
  labels: (string | string[])[];
  datasets: ChartDataset[];
  options: ChartOptions;
  answered: number;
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

  constructor(private elementRef: ElementRef<HTMLElement>) {}

  ngOnChanges() {
    const questions = this.survey?.questions || [];
    this.questionCharts = aggregateSurvey(questions, this.submissions).questions
      .filter(isChartable)
      .map(aggregate => this.questionChart(aggregate, questions[aggregate.index].body));
  }

  showQuestion(index: number) {
    this.elementRef.nativeElement.querySelector(`#survey-question-card-${index + 1}`).scrollIntoView();
  }

  private questionChart(aggregate: ChoiceAggregate | RatingAggregate, body: string): QuestionChart {
    const isMultiSelect = aggregate.type === 'selectMultiple';
    const isBar = aggregate.type !== 'select';
    const labels = chartLabels(aggregate);
    return {
      index: aggregate.index,
      body,
      type: isBar ? 'bar' : 'doughnut',
      labels,
      datasets: [ {
        data: aggregate.counts.map(({ count }) => isMultiSelect ? percent(count, aggregate.answered) : count),
        backgroundColor: chartColors(labels.length)
      } ],
      options: isBar ? this.barOptions(aggregate.type === 'ratingScale', isMultiSelect, labels.some(Array.isArray)) : {},
      answered: aggregate.answered,
      isMultiSelect
    };
  }

  private barOptions(isRatingScale: boolean, isPercent: boolean, hasPointLabels: boolean): ChartOptions {
    return {
      plugins: { legend: { display: false } },
      scales: {
        x: {
          title: { display: true, text: isRatingScale ? $localize`Rating` : $localize`Choice` },
          ticks: hasPointLabels ? { autoSkip: false } : {}
        },
        y: {
          beginAtZero: true,
          max: isPercent ? 100 : undefined,
          ticks: { precision: 0 },
          title: { display: true, text: isRatingScale ? $localize`Number of responses` : $localize`% of responses` }
        }
      }
    };
  }

}
