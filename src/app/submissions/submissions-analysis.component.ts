import {
  Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, QueryList, SimpleChanges, ViewChildren
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import {
  MatAccordion, MatExpansionPanel, MatExpansionPanelContent, MatExpansionPanelHeader, MatExpansionPanelTitle
} from '@angular/material/expansion';
import { MatOption, MatSelect } from '@angular/material/select';
import { EMPTY, Subscription, throwError, timer } from 'rxjs';
import { catchError, exhaustMap, finalize, takeWhile } from 'rxjs/operators';

import { AiChatService } from '@shared/ai/ai-chat.service';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetMarkdownComponent } from '@shared/markdown/planet-markdown.component';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';

import { AIProvider } from '../chat/chat.model';
import { questionLabel } from '../exams/exams.utils';
import { chartableQuestionIndexes } from './survey-aggregates';
import {
  SurveyAnalysis, SurveyAnalysisState, canAnalyseSurveys, isOutdated, questionAnalyses, surveyAnalysisState
} from './survey-analysis';
import { SubmissionsService } from './submissions.service';

const pollMs = 5000;

@Component({
  selector: 'planet-submissions-analysis',
  templateUrl: './submissions-analysis.component.html',
  styleUrls: [ './submissions-analysis.component.scss' ],
  imports: [
    DatePipe, FormsModule, MatAccordion, MatButton, MatExpansionPanel, MatExpansionPanelContent, MatExpansionPanelHeader,
    MatExpansionPanelTitle, MatFormField, MatLabel, MatIcon, MatOption, MatSelect,
    PlanetMarkdownComponent, PlanetLoadingSpinnerComponent
  ]
})
export class SubmissionsAnalysisComponent implements OnInit, OnChanges, OnDestroy {

  @Input() surveyId: string;
  @Input() survey: any;
  @Input() submissions: any[] = [];
  @Input() filter = '';
  @Output() showChart = new EventEmitter<number>();
  @ViewChildren(MatExpansionPanel) panels: QueryList<MatExpansionPanel>;
  analysis: SurveyAnalysis | undefined;
  state: SurveyAnalysisState | 'loading' | 'unavailable' = 'loading';
  outdated = false;
  providers: AIProvider[] | undefined;
  provider: AIProvider;
  questions: { index: number, title: string, analysis: string | undefined, gist: string, hasChart: boolean }[] = [];
  isStarting = false;
  private request: Subscription;
  private providersRequest: Subscription;

  constructor(
    private elementRef: ElementRef<HTMLElement>,
    private aiChatService: AiChatService,
    private planetMessageService: PlanetMessageService,
    private markdownRenderService: MarkdownRenderService,
    private submissionsService: SubmissionsService
  ) {}

  ngOnInit() {
    this.providersRequest = this.aiChatService.listAIProviders().subscribe(providers => {
      this.providers = providers.filter(canAnalyseSurveys);
      this.provider = this.providers.find(({ name }) => name === this.provider?.name) ?? this.providers[0];
    });
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes.surveyId || changes.filter) {
      this.load();
    }
    if (changes.survey) {
      this.setQuestions();
    }
    if (this.state !== 'loading' && this.state !== 'unavailable') {
      this.setState();
    }
  }

  ngOnDestroy() {
    this.request?.unsubscribe();
    this.providersRequest?.unsubscribe();
  }

  run() {
    this.isStarting = true;
    this.request?.unsubscribe();
    const start = this.submissionsService.startSurveyAnalysis(this.surveyId, this.filter, this.survey, this.submissions, this.provider);
    this.request = start.pipe(finalize(() => this.isStarting = false)).subscribe({
      next: () => this.load(),
      error: response => response.status === 409 ?
        this.load() :
        this.planetMessageService.showAlert($localize`The AI analysis could not start: ${response.error?.message ?? ''}`)
    });
  }

  showQuestion(index: number) {
    this.panels.get(index).open();
    this.elementRef.nativeElement.querySelector(`#survey-analysis-question-${index + 1}`).scrollIntoView();
  }

  private load() {
    this.request?.unsubscribe();
    this.state = 'loading';
    const read = () => this.submissionsService.getSurveyAnalysis(this.surveyId, this.filter).pipe(
      catchError(error => error.status === 0 || error.status >= 500 ? EMPTY : throwError(() => error))
    );
    this.request = timer(0, pollMs).pipe(
      exhaustMap(read),
      takeWhile(analysis => analysis?.status === 'running', true)
    ).subscribe({
      next: analysis => {
        this.analysis = analysis;
        this.setQuestions();
        this.setState();
      },
      error: () => {
        this.analysis = undefined;
        this.questions = [];
        this.state = 'unavailable';
      }
    });
  }

  private setState() {
    this.state = surveyAnalysisState(this.analysis, this.submissions);
    this.outdated = isOutdated(this.analysis, this.submissions);
  }

  private setQuestions() {
    const result = this.analysis?.analysis;
    if (!result || !this.survey) {
      this.questions = [];
      return;
    }
    const charted = new Set(chartableQuestionIndexes(this.survey.questions));
    this.questions = questionAnalyses(this.survey.questions, result).map(({ index, question, analysis }) => ({
      index,
      title: questionLabel(this.markdownRenderService, question.body),
      analysis,
      gist: analysis ?
        this.markdownRenderService.toPlainText(analysis).split(/\n|(?<=[.!?])\s/)[0] :
        $localize`No analysis for this question.`,
      hasChart: charted.has(index)
    }));
  }

}
