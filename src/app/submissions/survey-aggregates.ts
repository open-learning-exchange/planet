export interface Count {
  label: string;
  count: number;
}

interface QuestionAggregateBase {
  index: number;
  answered: number;
  counts: Count[];
}

export interface ChoiceAggregate extends QuestionAggregateBase {
  type: 'select' | 'selectMultiple';
  selections: number;
  otherAnswers: Count[];
}

export interface RatingAggregate extends QuestionAggregateBase {
  type: 'ratingScale';
  mean: number | null;
  scaleLabels: string[];
}

export interface TextAggregate extends QuestionAggregateBase {
  type: 'input' | 'textarea';
}

export type QuestionAggregate = ChoiceAggregate | RatingAggregate | TextAggregate;

export interface ScorecardRun {
  scaleMax: number;
  questions: number[];
}

export interface SurveyAggregates {
  respondents: number;
  questions: QuestionAggregate[];
  scorecards: ScorecardRun[];
}

const chartableTypes = [ 'select', 'selectMultiple', 'ratingScale' ];

export const isChartable = (aggregate: QuestionAggregate): aggregate is ChoiceAggregate | RatingAggregate =>
  chartableTypes.includes(aggregate.type);

export const chartableQuestionIndexes = (questions: any[] = []): number[] =>
  questions.flatMap((question, index) => chartableTypes.includes(question.type) ? [ index ] : []);

export const rounded = (total: number, divisor: number, places: number) => Math.round(total * 10 ** places / divisor) / 10 ** places;

export const percent = (count: number, total: number) => total > 0 ? rounded(count * 100, total, 1) : 0;

const scaleMaxOf = question => question.scaleMax ?? 9;

const sumOf = (counts: Count[]) => counts.reduce((total, { count }) => total + count, 0);

export const choiceOptions = (question): { id: string, text: string }[] => [
  ...question.choices,
  ...(question.hasOtherOption ? [ { id: 'other', text: $localize`Other` } ] : [])
];

export const answerOptions = (question): { id: string, text: string }[] => question.type === 'ratingScale' ?
  Array.from({ length: scaleMaxOf(question) }, (_, point) => ({
    id: `${point + 1}`, text: `${point + 1} ${question.scaleLabels?.[point] ?? ''}`.trim()
  })) :
  choiceOptions(question);

const groupedTexts = (texts: any[]): Count[] => {
  const counts = new Map<string, number>();
  texts.map(text => `${text ?? ''}`.trim()).filter(text => text).forEach(text => counts.set(text, (counts.get(text) ?? 0) + 1));
  return [ ...counts ].map(([ label, count ]) => ({ label, count })).sort((a, b) => b.count - a.count);
};

const selectionsOf = (answer): any[] => answer?.value ? [].concat(answer.value) : [];

const otherChecker = (question): (selection) => boolean => {
  const texts = new Set<string>(question.choices.map(choice => choice.text));
  return selection => {
    // myPlanet saves a single choice's Other answer as the typed text alone
    const isMyPlanetOther = question.hasOtherOption && typeof selection === 'string' && !texts.has(selection);
    return isMyPlanetOther || selection.isOther || selection.id === 'other';
  };
};

export const choicePicker = (question): (answer) => string[] => {
  const other = $localize`Other`;
  const isOther = otherChecker(question);
  const textById = new Map<string, string>(question.choices.filter(choice => choice.id).map(choice => [ choice.id, choice.text ]));
  // myPlanet Lite saves a translated label with the original choice id
  const label = selection => isOther(selection) ? other : textById.get(selection.id) ?? selection.text ?? selection;
  return answer => [ ...new Set<string>(selectionsOf(answer).map(label)) ];
};

const ratingOf = (answer): string | undefined => answer?.value?.toString();

export const answerMatcher = (question, optionIds: string[]): (answer) => boolean => {
  if (question.type === 'ratingScale') {
    return answer => optionIds.includes(ratingOf(answer));
  }
  const pick = choicePicker(question);
  const labels = new Set(choiceOptions(question).filter(({ id }) => optionIds.includes(id)).map(({ text }) => text));
  return answer => pick(answer).some(label => labels.has(label));
};

const otherAnswers = (question, index: number, submissions: any[]): Count[] => {
  if (!question.hasOtherOption) {
    return [];
  }
  const selections = submissions.flatMap(submission => selectionsOf(submission.answers[index]));
  return groupedTexts(selections.filter(otherChecker(question)).map(selection => selection.text ?? selection));
};

const choiceAggregate = (question, index: number, submissions: any[]): ChoiceAggregate => {
  const pick = choicePicker(question);
  const counts = new Map<string, number>(choiceOptions(question).map(choice => [ choice.text, 0 ]));
  let answered = 0;
  submissions.forEach(submission => {
    const picked = pick(submission.answers[index]);
    picked.filter(label => counts.has(label)).forEach(label => counts.set(label, counts.get(label) + 1));
    if (picked.length) {
      answered++;
    }
  });
  const choiceCounts = [ ...counts ].map(([ label, count ]) => ({ label, count }));
  return {
    index, type: question.type, answered, selections: sumOf(choiceCounts), counts: choiceCounts,
    otherAnswers: otherAnswers(question, index, submissions)
  };
};

const ratingAggregate = (question, index: number, submissions: any[]): RatingAggregate => {
  const counts = Array.from({ length: scaleMaxOf(question) }, (_, point) => ({ label: `${point + 1}`, count: 0 }));
  let answered = 0;
  let sum = 0;
  submissions.forEach(submission => {
    const value = ratingOf(submission.answers[index]);
    const point = counts.find(({ label }) => label === value);
    if (point) {
      point.count++;
      answered++;
      sum += Number(point.label);
    }
  });
  const mean = answered ? rounded(sum, answered, 2) : null;
  return { index, type: 'ratingScale', answered, mean, counts, scaleLabels: question.scaleLabels ?? [] };
};

const wrapWords = (text: string, width = 12) => text.split(/\s+/).reduce((lines: string[], word) => {
  const last = lines.at(-1);
  return last && `${last} ${word}`.length <= width ? [ ...lines.slice(0, -1), `${last} ${word}` ] : [ ...lines, word ];
}, []);

export const chartLabels = (aggregate: ChoiceAggregate | RatingAggregate): (string | string[])[] =>
  aggregate.counts.map(({ label }, point) => {
    const pointLabel = aggregate.type === 'ratingScale' ? aggregate.scaleLabels[point] : '';
    return pointLabel ? [ label, ...wrapWords(pointLabel) ] : label;
  });

const textAggregate = (question, index: number, submissions: any[]): TextAggregate => {
  const counts = groupedTexts(submissions.map(submission => submission.answers[index]?.value));
  return { index, type: question.type, answered: sumOf(counts), counts };
};

const aggregateQuestion = (question, index: number, submissions: any[]): QuestionAggregate => {
  switch (question.type) {
    case 'select':
    case 'selectMultiple':
      return choiceAggregate(question, index, submissions);
    case 'ratingScale':
      return ratingAggregate(question, index, submissions);
    case 'input':
    case 'textarea':
      return textAggregate(question, index, submissions);
    default:
      return { index, type: question.type, answered: 0, counts: [] };
  }
};

// A scorecard is two or more rating questions in a row on the same scale
const scorecardRuns = (questions: any[]): ScorecardRun[] => {
  const runs: ScorecardRun[] = [];
  questions.forEach((question, index) => {
    if (question.type !== 'ratingScale') {
      return;
    }
    const last = runs.at(-1);
    if (last?.scaleMax === scaleMaxOf(question) && last.questions.at(-1) === index - 1) {
      last.questions.push(index);
    } else {
      runs.push({ scaleMax: scaleMaxOf(question), questions: [ index ] });
    }
  });
  return runs.filter(run => run.questions.length > 1);
};

export const aggregateSurvey = (questions: any[], submissions: any[]): SurveyAggregates => ({
  respondents: submissions.length,
  questions: questions.map((question, index) => aggregateQuestion(question, index, submissions)),
  scorecards: scorecardRuns(questions)
});
