import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild } from '@angular/core';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import type { ChartDataset, ChartOptions } from 'chart.js';

import { chartColors } from '@shared/charts/chart.utils';
import { PlanetChartComponent, PlanetChartType } from '@shared/charts/planet-chart.component';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { AnswerFilter } from './survey-answer-filters.component';
import { ChoiceAggregate, RatingAggregate, aggregateSurvey, choiceOptions, isChartable, percent } from './survey-aggregates';

export interface AnswerPick {
  question: number;
  choiceId: string;
  label: string;
  count: number;
}

interface QuestionChart {
  index: number;
  body: string;
  type: PlanetChartType;
  labels: string[];
  datasets: ChartDataset[];
  options: ChartOptions;
  answered: number;
  isMultiSelect: boolean;
  picks: AnswerPick[];
}

@Component({
  selector: 'planet-submissions-results',
  templateUrl: './submissions-results.component.html',
  styleUrls: [ './submissions-results.component.scss' ],
  imports: [ MatMenu, MatMenuItem, MatMenuTrigger, PlanetChartComponent, PlanetMarkdownComponent, PlanetLoadingSpinnerComponent ]
})
export class SubmissionsResultsComponent implements OnChanges {

  @Input() survey: any;
  @Input() submissions: any[] = [];
  @Input() answerFilters: AnswerFilter[] = [];
  @ViewChild(MatMenuTrigger) pickMenuTrigger: MatMenuTrigger;
  @ViewChild('pickMenuAnchor') pickMenuAnchor: ElementRef<HTMLElement>;
  @Output() filterAnswer = new EventEmitter<AnswerPick>();
  questionCharts: QuestionChart[] = [];
  menuPick: AnswerPick | null = null;

  constructor(private elementRef: ElementRef<HTMLElement>) {}

  ngOnChanges() {
    const questions = this.survey?.questions || [];
    this.questionCharts = aggregateSurvey(questions, this.submissions).questions
      .filter(isChartable)
      .map(aggregate => this.questionChart(aggregate, questions[aggregate.index]));
  }

  isFiltered(index: number) {
    return this.answerFilters.some(({ question }) => question === index);
  }

  showQuestion(index: number) {
    this.elementRef.nativeElement.querySelector(`#survey-question-card-${index + 1}`).scrollIntoView();
  }

  openPickMenu(questionChart: QuestionChart, { index, x, y }: { index: number, x: number, y: number }) {
    this.menuPick = questionChart.picks[index];
    this.pickMenuAnchor.nativeElement.style.left = `${x}px`;
    this.pickMenuAnchor.nativeElement.style.top = `${y}px`;
    this.pickMenuTrigger.openMenu();
  }

  private questionChart(aggregate: ChoiceAggregate | RatingAggregate, question): QuestionChart {
    const isMultiSelect = aggregate.type === 'selectMultiple';
    const isBar = aggregate.type !== 'select';
    const labels = aggregate.counts.map(({ label }) => label);
    return {
      index: aggregate.index,
      body: question.body,
      type: isBar ? 'bar' : 'doughnut',
      labels,
      datasets: [ {
        data: aggregate.counts.map(({ count }) => isMultiSelect ? percent(count, aggregate.answered) : count),
        backgroundColor: chartColors(labels.length)
      } ],
      options: isBar ? this.barOptions(aggregate.type === 'ratingScale', isMultiSelect) : {},
      answered: aggregate.answered,
      isMultiSelect,
      picks: aggregate.type === 'ratingScale' ? [] : aggregate.counts.map(({ label, count }) => ({
        question: aggregate.index,
        choiceId: choiceOptions(question).find(choice => choice.text === label)?.id,
        label,
        count
      }))
    };
  }

  private barOptions(isRatingScale: boolean, isPercent: boolean): ChartOptions {
    return {
      plugins: { legend: { display: false } },
      scales: {
        x: { title: { display: true, text: isRatingScale ? $localize`Rating` : $localize`Choice` } },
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
