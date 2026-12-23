import { appSourceLabel } from '@shared/android/app-source';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';

import { questionLabel } from '../exams/exams.utils';
import { Count, QuestionAggregate, RatingAggregate, aggregateSurvey, percent, submissionTeamId } from './survey-aggregates';

interface Rating {
  index: number;
  label: string;
  answered: number;
  mean: number;
  width: number;
}

interface RatingScale {
  scaleMax: number;
  ratings: Rating[];
}

interface TopAnswers {
  index: number;
  title: string;
  answered: number;
  answers: (Count & { percent: number })[];
}

export interface SurveyOverview {
  responses: number;
  firstSubmitted: number;
  lastSubmitted: number;
  submitters: number;
  withoutAccount: number;
  teams: number;
  withoutTeam: number;
  sources: Count[];
  ratingScales: RatingScale[];
  topAnswers: TopAnswers[];
}

const maxAnswers = 3;

const countBy = (labels: string[]): Count[] => {
  const counts = new Map<string, number>();
  labels.forEach(label => counts.set(label, (counts.get(label) ?? 0) + 1));
  return [ ...counts ].map(([ label, count ]) => ({ label, count })).sort((a, b) => b.count - a.count);
};

const submissionTotals = (submissions: any[]) => {
  const times = submissions.map(submission => submission.lastUpdateTime).sort((a, b) => a - b);
  const named = submissions.filter(submission => submission.user.name);
  const teamIds = submissions.map(submissionTeamId).filter(id => id);
  return {
    responses: submissions.length,
    firstSubmitted: times[0],
    lastSubmitted: times.at(-1),
    submitters: new Set(named.map(({ user, source }) => `${user.name}@${source}`)).size,
    withoutAccount: submissions.length - named.length,
    teams: new Set(teamIds).size,
    withoutTeam: submissions.length - teamIds.length,
    sources: countBy(submissions.map(appSourceLabel))
  };
};

const scalesOf = (questions: QuestionAggregate[], label: (index: number) => string): RatingScale[] => {
  const rated = questions.filter((question): question is RatingAggregate => question.type === 'ratingScale' && question.mean !== null);
  const scales = [ ...new Set(rated.map(({ counts }) => counts.length)) ];
  return scales.map(scaleMax => ({
    scaleMax,
    ratings: rated.filter(({ counts }) => counts.length === scaleMax).map(({ index, answered, mean }) => ({
      index, label: label(index), answered, mean, width: percent(mean - 1, scaleMax - 1)
    })).sort((a, b) => a.mean - b.mean)
  }));
};

const topAnswersOf = (questions: QuestionAggregate[], label: (index: number) => string): TopAnswers[] => questions
  .filter(({ type }) => type === 'select' || type === 'selectMultiple')
  .map(({ index, answered, counts }) => ({
    index,
    title: label(index),
    answered,
    answers: counts.filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, maxAnswers)
      .map(({ label: answer, count }) => ({ label: answer, count, percent: percent(count, answered) }))
  }))
  .filter(({ answers }) => answers.length > 0);

export const surveyOverview = (questions: any[], submissions: any[], markdownRenderService: MarkdownRenderService): SurveyOverview => {
  const label = (index: number) => `${index + 1}: ${questionLabel(markdownRenderService, questions[index].body)}`;
  const aggregates = aggregateSurvey(questions, submissions).questions;
  return {
    ...submissionTotals(submissions),
    ratingScales: scalesOf(aggregates, label),
    topAnswers: topAnswersOf(aggregates, label)
  };
};
