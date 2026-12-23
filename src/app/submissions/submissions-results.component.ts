import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild } from '@angular/core';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';

import { PlanetChartComponent } from '@shared/charts/planet-chart.component';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { questionLabel } from '../exams/exams.utils';
import { AnswerFilter } from './survey-answer-filters.component';
import { ChoiceAggregate, RatingAggregate, choiceOptions } from './survey-aggregates';
import { SurveyChart, surveyCharts } from './survey-charts';
import { SurveyComparison } from './survey-comparison';

export interface AnswerPick {
  question: number;
  choiceId: string;
  label: string;
  count: number;
}

interface QuestionChart extends SurveyChart {
  index: number;
  title: string;
  body: string;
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
  @Input() comparison: SurveyComparison | null = null;
  @ViewChild(MatMenuTrigger) pickMenuTrigger: MatMenuTrigger;
  @ViewChild('pickMenuAnchor') pickMenuAnchor: ElementRef<HTMLElement>;
  @Output() filterAnswer = new EventEmitter<AnswerPick>();
  questionCharts: QuestionChart[] = [];
  notes: string[] = [];
  menuPick: AnswerPick | null = null;

  constructor(
    private elementRef: ElementRef<HTMLElement>,
    private markdownRenderService: MarkdownRenderService
  ) {}

  ngOnChanges() {
    const questions = this.survey?.questions || [];
    const { charts, notes } = surveyCharts(questions, this.submissions, this.comparison);
    this.notes = notes;
    this.questionCharts = charts.map(({ aggregate, chart }) => ({
      ...chart,
      index: aggregate.index,
      title: `${aggregate.index + 1}: ${questionLabel(this.markdownRenderService, questions[aggregate.index].body)}`,
      body: questions[aggregate.index].body,
      isMultiSelect: aggregate.type === 'selectMultiple',
      picks: this.answerPicks(aggregate, questions[aggregate.index])
    }));
  }

  isFiltered(index: number) {
    return this.answerFilters.some(({ question }) => question === index);
  }

  showQuestion(index: number) {
    this.elementRef.nativeElement.querySelector(`#survey-question-card-${index + 1}`).scrollIntoView();
  }

  openPickMenu({ picks }: QuestionChart, { index, x, y }: { index: number, x: number, y: number }) {
    this.menuPick = picks[index];
    this.pickMenuAnchor.nativeElement.style.left = `${x}px`;
    this.pickMenuAnchor.nativeElement.style.top = `${y}px`;
    this.pickMenuTrigger.openMenu();
  }

  private answerPicks(aggregate: ChoiceAggregate | RatingAggregate, question): AnswerPick[] {
    return aggregate.type === 'ratingScale' ? [] : aggregate.counts.map(({ label, count }) => ({
      question: aggregate.index,
      choiceId: choiceOptions(question).find(choice => choice.text === label)?.id,
      label,
      count
    }));
  }

}
