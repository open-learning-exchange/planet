import { AIProvider } from '../chat/chat.model';
import { Count, QuestionAggregate, aggregateSurvey, choicePicker, isChartable, percent } from './survey-aggregates';

const maxTextAnswers = 200;
const maxLinks = 30;
const minGroupSize = 15;
const minDeviationsFromChance = 5;

interface AnswerLink {
  question: number;
  answer: string;
  otherQuestion: number;
  otherAnswer: string;
  both: number;
  chose: number;
  percent: number;
  percentOfRest: number;
  strength: number;
  isReportable: boolean;
}

interface ChoiceRespondents {
  question: number;
  answered: Set<number>;
  choices: { label: string, respondents: Set<number> }[];
}

const shared = (one: Set<number>, other: Set<number>) => new Set([ ...one ].filter(respondent => other.has(respondent)));

const choiceRespondents = (question, aggregate: QuestionAggregate, submissions: any[]): ChoiceRespondents => {
  const pick = choicePicker(question);
  const picked = submissions.map(submission => pick(submission.answers[aggregate.index]));
  const respondentsWho = (matches: (labels: string[]) => boolean) =>
    new Set(picked.flatMap((labels, respondent) => matches(labels) ? [ respondent ] : []));
  return {
    question: aggregate.index + 1,
    answered: respondentsWho(labels => labels.length > 0),
    choices: aggregate.counts.map(({ label }) => ({ label, respondents: respondentsWho(labels => labels.includes(label)) }))
  };
};

const strongestLink = (first: ChoiceRespondents, second: ChoiceRespondents): AnswerLink | undefined => {
  const total = shared(first.answered, second.answered).size;
  const largeEnough = ({ respondents }) => respondents.size >= minGroupSize && total - respondents.size >= minGroupSize;
  const within = (choices: ChoiceRespondents['choices'], answered: Set<number>) =>
    choices.map(({ label, respondents }) => ({ label, respondents: shared(respondents, answered) })).filter(largeEnough);
  const secondChoices = within(second.choices, first.answered);
  return within(first.choices, second.answered).flatMap(choice => secondChoices.map(other => {
    const chose = choice.respondents.size;
    const choseOther = other.respondents.size;
    const both = shared(choice.respondents, other.respondents).size;
    const strength = (total * both - chose * choseOther) / Math.sqrt(chose * choseOther * (total - chose) * (total - choseOther));
    const isSameAnswer = both === chose && both === choseOther;
    return {
      question: first.question, answer: choice.label, otherQuestion: second.question, otherAnswer: other.label,
      both, chose, percent: percent(both, chose), percentOfRest: percent(choseOther - both, total - chose),
      strength, isReportable: !isSameAnswer && strength * Math.sqrt(total) >= minDeviationsFromChance
    };
  })).filter(link => link.isReportable).sort((a, b) => b.strength - a.strength)[0];
};

const strongestLinks = (questions: any[], aggregates: QuestionAggregate[], submissions: any[]) => {
  const choiceQuestions = aggregates
    .filter(({ type }) => type === 'select' || type === 'selectMultiple')
    .map(aggregate => choiceRespondents(questions[aggregate.index], aggregate, submissions));
  return choiceQuestions
    .flatMap((first, index) => choiceQuestions.slice(index + 1).map(second => strongestLink(first, second)))
    .filter(link => link)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxLinks)
    .map(({ strength, isReportable, ...link }) => link);
};

const sampledAnswers = (counts: Count[]): Count[] => {
  if (counts.length <= maxTextAnswers) {
    return counts;
  }
  const repeated = counts.filter(({ count }) => count > 1).slice(0, maxTextAnswers);
  const single = counts.filter(({ count }) => count === 1);
  const room = maxTextAnswers - repeated.length;
  return [ ...repeated, ...Array.from({ length: room }, (_, index) => single[Math.floor(index * single.length / room)]) ];
};

const questionResults = (body: string, aggregate: QuestionAggregate, respondents: number) => {
  const { index, type, answered, counts } = aggregate;
  const base = { number: index + 1, question: body, type, answered, skipped: respondents - answered };
  if (!isChartable(aggregate)) {
    return { ...base, answers: sampledAnswers(counts), answersNotShown: Math.max(counts.length - maxTextAnswers, 0) };
  }
  const choices = counts.map(({ label, count }) => ({ label, count, percent: percent(count, answered) }));
  return aggregate.type === 'ratingScale' ?
    { ...base, mean: aggregate.mean, scaleMax: counts.length, choices } :
    { ...base, choices, otherAnswers: sampledAnswers(aggregate.otherAnswers) };
};

export const surveyAnalysisPayload = ({ name, description, questions }, submissions: any[]) => {
  const { respondents, questions: aggregates, scorecards } = aggregateSurvey(questions, submissions);
  return {
    name,
    description,
    respondents,
    questions: aggregates.map(aggregate => questionResults(questions[aggregate.index].body, aggregate, respondents)),
    scorecards: scorecards.map(({ scaleMax, questions: indexes }) => ({ scaleMax, questions: indexes.map(index => index + 1) })),
    links: strongestLinks(questions, aggregates, submissions)
  };
};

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

export const questionAnalyses = (questions: any[], result: SurveyAnalysisResult) => {
  const byNumber = new Map(result.questions.map(({ number, analysis }) => [ number, analysis ]));
  return questions.map((question, index) => ({ index, question, analysis: byNumber.get(index + 1) }));
};

export const canAnalyseSurveys = (provider: AIProvider) => !!provider.capabilities?.structuredOutput;
