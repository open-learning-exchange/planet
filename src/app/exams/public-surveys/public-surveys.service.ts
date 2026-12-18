import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';

import type { GenderValue } from '@shared/demographics/gender.constants';

import { environment } from '../../../environments/environment';
import { ExamAnswerValue } from '../exams-take/exam-answer.helpers';

export interface PublicSurveyDemographics {
  age?: number;
  gender?: GenderValue;
}

export interface PublicSurveyTeam {
  _id: string;
  name: string;
  type: string;
}

export interface PublicSurvey {
  _id: string;
  questionsVersion: string;
  name: string;
  description?: string;
  questions: any[];
  type: 'survey';
}

export interface PublicSurveyResponse {
  survey: PublicSurvey;
  team: PublicSurveyTeam;
}

@Injectable({
  providedIn: 'root'
})
export class PublicSurveysService {
  private readonly baseUrl = `${environment.gatewayAddress}/public/surveys`;

  constructor(private http: HttpClient) {}

  getSurvey(teamId: string, surveyId: string) {
    return this.http.get<PublicSurveyResponse>(`${this.baseUrl}/${teamId}/${surveyId}`);
  }

  submitSurvey(teamId: string, survey: PublicSurvey, answers: ExamAnswerValue[], user?: PublicSurveyDemographics) {
    const { questionsVersion } = survey;
    return this.http.post(`${this.baseUrl}/${teamId}/${survey._id}/submissions`, { questionsVersion, answers, user });
  }
}
