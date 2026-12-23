import { Count, QuestionAggregate, aggregateSurvey, isChartable, percent } from './survey-aggregates';
import { TeamOf, groupFindings } from './survey-group-findings';

const maxTextAnswers = 200;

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
  if (aggregate.type === 'ratingScale') {
    const points = choices.map((choice, point) => ({ ...choice, meaning: aggregate.scaleLabels[point] || undefined }));
    return { ...base, mean: aggregate.mean, scaleMax: counts.length, choices: points };
  }
  return { ...base, choices, otherAnswers: sampledAnswers(aggregate.otherAnswers) };
};

export const surveyAnalysisPayload = ({ name, description, questions }, submissions: any[], teamOf: TeamOf) => {
  const { respondents, questions: aggregates, scorecards } = aggregateSurvey(questions, submissions);
  return {
    name,
    description,
    respondents,
    questions: aggregates.map(aggregate => questionResults(questions[aggregate.index].body, aggregate, respondents)),
    scorecards: scorecards.map(({ scaleMax, questions: indexes }) => ({ scaleMax, questions: indexes.map(index => index + 1) })),
    groupFindings: groupFindings(questions, aggregates, submissions, teamOf)
  };
};
