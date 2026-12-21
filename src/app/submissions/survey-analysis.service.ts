import { Inject, Injectable, LOCALE_ID } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { surveyAnalysisPrompt } from '@shared/ai/ai-prompts.constants';
import { CouchService } from '@shared/database/couchdb.service';

import { AIProvider } from '../chat/chat.model';
import { surveyAnalysisPayload } from './survey-analysis';

export interface SurveyAnalysisResult {
  summary: string;
  questions: { number: number, analysis: string }[];
  correlations: string;
  recommendations: string;
}

export interface SurveyAnalysis {
  _id: string;
  surveyId: string;
  filter: string;
  status: 'running' | 'done' | 'failed';
  startedAt: number;
  startedBy: string;
  provider: string;
  error?: string;
  analysis?: SurveyAnalysisResult;
  responses?: number;
  lastSubmissionTime?: number;
  completedAt?: number;
  analysedBy?: string;
  model?: string;
}

export type SurveyAnalysisState = 'none' | 'running' | 'failed' | 'current' | 'outdated';

export const lastSubmissionTime = (submissions: any[]) =>
  submissions.reduce((latest, { lastUpdateTime }) => Math.max(latest, lastUpdateTime || 0), 0);

export const isOutdated = (analysis: SurveyAnalysis | undefined, submissions: any[]) => !!analysis?.analysis &&
  (analysis.responses !== submissions.length || analysis.lastSubmissionTime !== lastSubmissionTime(submissions));

export const surveyAnalysisState = (analysis: SurveyAnalysis | undefined, submissions: any[]): SurveyAnalysisState => {
  if (analysis?.status === 'running' || analysis?.status === 'failed') {
    return analysis.status;
  }
  if (!analysis?.analysis) {
    return 'none';
  }
  return isOutdated(analysis, submissions) ? 'outdated' : 'current';
};

// The analysis's first sentence or line, as plain text: the prompt asks for its main finding there
export const analysisGist = (markdown: string) => {
  const text = markdown.replace(/\*\*|__|`/g, '').replace(/^\s*(#+|>|[-+*])\s+/gm, '').trim();
  return text.split(/\n|(?<=[.!?])\s/)[0];
};

// Every question of the survey, in order, whatever entries the model returned
export const questionAnalyses = (questions: any[], result: SurveyAnalysisResult) => {
  const byNumber = new Map(result.questions.map(({ number, analysis }) => [ number, analysis ]));
  return questions.map((question, index) => ({ index, question, analysis: byNumber.get(index + 1) }));
};

export const canAnalyseSurveys = (provider: AIProvider) => !!provider.capabilities?.structuredOutput;

@Injectable({
  providedIn: 'root'
})
export class SurveyAnalysisService {

  constructor(
    private couchService: CouchService,
    @Inject(LOCALE_ID) private localeId: string
  ) {}

  get(surveyId: string, filter: string): Observable<SurveyAnalysis | undefined> {
    return this.couchService.gatewayGet(`/surveys/${encodeURIComponent(surveyId)}/analysis`, { filter }).pipe(
      catchError(error => error.status === 404 ? of(undefined) : throwError(() => error))
    );
  }

  start(surveyId: string, filter: string, survey: any, submissions: any[], aiProvider: AIProvider): Observable<SurveyAnalysis> {
    const language = new Intl.DisplayNames(this.localeId, { type: 'language' }).of(this.localeId);
    return this.couchService.gatewayPost(`/surveys/${encodeURIComponent(surveyId)}/analysis`, {
      filter,
      responses: submissions.length,
      lastSubmissionTime: lastSubmissionTime(submissions),
      content: surveyAnalysisPrompt(language, JSON.stringify(surveyAnalysisPayload(survey, submissions))),
      aiProvider: { name: aiProvider.name }
    });
  }

}
