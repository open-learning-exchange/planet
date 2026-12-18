import { Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild } from '@angular/core';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';

import { PlanetChartComponent } from '@shared/charts/planet-chart.component';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { truncateText } from '@shared/utils';

import { questionLabel } from '../exams/exams.utils';
import { AnswerFilter } from './survey-answer-filters.component';
import { ChoiceAggregate, RatingAggregate, aggregateSurvey, answerOptions, isChartable } from './survey-aggregates';
import { SurveyChart, questionChart } from './survey-charts';

export interface AnswerPick {
  question: number;
  choiceId: string;
  label: string;
  count: number;
}

interface QuestionChart extends SurveyChart {
  index: number;
  title: string;
  menuLabel: string;
  body: string;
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
  textQuestions = 0;
  menuPick: AnswerPick | null = null;

  constructor(
    private elementRef: ElementRef<HTMLElement>,
    private markdownRenderService: MarkdownRenderService
  ) {}

  ngOnChanges() {
    const questions = this.survey?.questions || [];
    this.textQuestions = questions.filter(({ type }) => type === 'input' || type === 'textarea').length;
    this.questionCharts = aggregateSurvey(questions, this.submissions).questions.filter(isChartable).map(aggregate => {
      const { index, answered, type } = aggregate;
      const { body } = questions[index];
      const title = `${index + 1}: ${questionLabel(this.markdownRenderService, body)}`;
      return {
        ...questionChart(aggregate, this.submissions.length),
        index, title, menuLabel: truncateText(title, 60), body, answered,
        isMultiSelect: type === 'selectMultiple',
        picks: this.answerPicks(aggregate, questions[index])
      };
    });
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
    const options = answerOptions(question);
    return aggregate.counts.map(({ label, count }) => {
      const { id, text } = options.find(option => label === (aggregate.type === 'ratingScale' ? option.id : option.text));
      return { question: aggregate.index, choiceId: id, label: text, count };
    });
  }

}
