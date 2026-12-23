import { parseGender } from '@shared/demographics/gender.constants';
import { ageFromUser } from '@shared/utils';

import { QuestionAggregate, choicePicker, isChartable, percent, rounded } from './survey-aggregates';

const maxFindings = 30;
export const minGroupSize = 15;
const minExpectedUncommonRatings = 5;
const maxChanceOfFalseFinding = 0.05;
const ageRanges = [
  { label: '0–17', max: 17 }, { label: '18–29', max: 29 }, { label: '30–44', max: 44 }, { label: '45–59', max: 59 },
  { label: '60+', max: Infinity }
];

export type TeamOf = (submission: any) => { id: string | null, name?: string };

interface Group {
  source: string;
  description: Record<string, string | number>;
  values: (number | null)[];
}

interface Outcome {
  question: number;
  answer?: string;
  values: (number | null)[];
}

interface Side {
  of: number;
  total: number;
}

interface Comparison {
  group: Group;
  outcome: Outcome;
  inGroup: Side;
  everyoneElse: Side;
  uncommon: number;
  evidence: number;
}

const groupsBy = (source: string, keys: (string | null | undefined)[], describe: (key: string) => Group['description']): Group[] =>
  [ ...new Set(keys.filter(key => key)) ].map(key => ({
    source, description: describe(key), values: keys.map(other => other ? Number(other === key) : null)
  }));

const bothGroups = (one: Group, other: Group): Group => ({
  source: one.source,
  description: { ...one.description, ...other.description },
  values: one.values.map((value, index) => value === null || other.values[index] === null ? null : value * other.values[index])
});

// An account that sent several responses is a collector's, so its age and gender don't describe the respondents
export const markCollected = (submissions: any[]): any[] => {
  const accounts = submissions.map(({ user, source }) => user.name && `${user.name}@${source}`);
  const responses = new Map<string, number>();
  accounts.forEach(account => responses.set(account, (responses.get(account) ?? 0) + 1));
  return submissions.map((submission, index) => ({
    ...submission, isCollected: !!accounts[index] && responses.get(accounts[index]) > 1
  }));
};

const peopleGroups = (submissions: any[], teamOf: TeamOf): Group[] => {
  const respondents = submissions.map(({ user, isCollected }) => isCollected ? {} : user);
  const ageRangeOf = (respondent, index: number) => {
    const age = ageFromUser(submissions[index].lastUpdateTime, respondent);
    return age === null ? null : ageRanges.find(({ max }) => age <= max).label;
  };
  const ages = groupsBy('demographics', respondents.map(ageRangeOf), age => ({ age }));
  const genders = groupsBy('demographics', respondents.map(({ gender }) => parseGender(gender)), gender => ({ gender }));
  const teams = submissions.map(teamOf);
  const teamNames = new Map(teams.map(({ id, name }) => [ id, name ]));
  const teamGroups = groupsBy('team', teams.map(({ id }) => id), id => ({ team: teamNames.get(id) }))
    .filter(({ description }) => description.team)
    .map(group => ({ ...group, values: group.values.map(value => value ?? 0) }));
  return [ ...ages, ...genders, ...genders.flatMap(gender => ages.map(age => bothGroups(gender, age))), ...teamGroups ];
};

const outcomesOf = (question, { index, type, counts }: QuestionAggregate, submissions: any[]): Outcome[] => {
  if (type === 'ratingScale') {
    const points = counts.map(({ label }) => label);
    const ratings = submissions.map(submission => submission.answers[index]?.value?.toString());
    return [ { question: index + 1, values: ratings.map(rating => points.includes(rating) ? Number(rating) : null) } ];
  }
  const pick = choicePicker(question);
  const picked = submissions.map(submission => pick(submission.answers[index]));
  return counts.map(({ label }) => ({
    question: index + 1, answer: label,
    values: picked.map(labels => labels.length ? Number(labels.includes(label)) : null)
  }));
};

const mean = ({ total, of }: Side) => total / of;

// G-test: unlike comparing percentages by their standard error, it holds up when few people chose an answer
const choiceEvidence = (inGroup: Side, everyoneElse: Side) => {
  const share = mean({ total: inGroup.total + everyoneElse.total, of: inGroup.of + everyoneElse.of });
  const surprise = (count: number, expected: number) => count ? count * Math.log(count / expected) : 0;
  return [ inGroup, everyoneElse ].reduce((evidence, { total, of }) =>
    evidence + surprise(total, of * share) + surprise(of - total, of * (1 - share)), 0);
};

const ratingEvidence = (inGroup: Side, everyoneElse: Side, sumOfSquares: number) => {
  const all = { total: inGroup.total + everyoneElse.total, of: inGroup.of + everyoneElse.of };
  const variance = sumOfSquares / all.of - mean(all) ** 2;
  return (mean(inGroup) - mean(everyoneElse)) ** 2 / (variance * (1 / inGroup.of + 1 / everyoneElse.of)) / 2;
};

const compare = (group: Group, outcome: Outcome): Comparison => {
  const everyoneElse = { of: 0, total: 0 };
  const inGroup = { of: 0, total: 0 };
  const counts: Record<number, number> = {};
  let sumOfSquares = 0;
  outcome.values.forEach((value, index) => {
    if (value === null || group.values[index] === null) {
      return;
    }
    const side = group.values[index] ? inGroup : everyoneElse;
    side.of++;
    side.total += value;
    sumOfSquares += value ** 2;
    counts[value] = (counts[value] ?? 0) + 1;
  });
  const uncommon = inGroup.of + everyoneElse.of - Math.max(...Object.values(counts));
  const evidence = outcome.answer ? choiceEvidence(inGroup, everyoneElse) : ratingEvidence(inGroup, everyoneElse, sumOfSquares);
  return { group, outcome, inGroup, everyoneElse, uncommon, evidence };
};

const isLargeEnough = ({ outcome, inGroup, everyoneElse, uncommon }: Comparison) => {
  const smallerSide = Math.min(inGroup.of, everyoneElse.of);
  return smallerSide >= minGroupSize && (outcome.answer ?
    uncommon >= minGroupSize :
    smallerSide * uncommon / (inGroup.of + everyoneElse.of) >= minExpectedUncommonRatings);
};

const describeSide = ({ total, of }: Side, isChoice: boolean) =>
  isChoice ? { count: total, of, percent: percent(total, of) } : { mean: rounded(total, of, 2), of };

const strongestFindings = (comparisons: Comparison[]) => {
  const isSameAnswer = ({ group, outcome, inGroup, everyoneElse }: Comparison) =>
    group.description.question && outcome.answer && Math.abs(mean(inGroup) - mean(everyoneElse)) === 1;
  const found = new Set<string>();
  return comparisons
    .filter(comparison => !isSameAnswer(comparison))
    .sort((a, b) => b.evidence - a.evidence)
    .filter(({ group, outcome }) => {
      const key = `${group.source}|${outcome.question}`;
      return !found.has(key) && found.add(key);
    })
    .slice(0, maxFindings)
    .map(({ group, outcome: { question, answer }, inGroup, everyoneElse }) => ({
      group: group.description, question, answer,
      inGroup: describeSide(inGroup, !!answer), everyoneElse: describeSide(everyoneElse, !!answer)
    }));
};

export const groupFindings = (questions: any[], aggregates: QuestionAggregate[], submissions: any[], teamOf: TeamOf) => {
  const outcomes = aggregates.filter(isChartable).flatMap(aggregate => outcomesOf(questions[aggregate.index], aggregate, submissions));
  const choices = outcomes.filter(({ answer }) => answer);
  const compareAll = (group: Group, others: Outcome[]) => others.map(outcome => compare(group, outcome)).filter(isLargeEnough);
  const byPeople = peopleGroups(submissions, teamOf).flatMap(group => compareAll(group, outcomes));
  const byAnswers = choices.flatMap(({ question, answer, values }) => compareAll(
    { source: `${question}`, description: { question, answer }, values },
    outcomes.filter(outcome => outcome.question !== question && (!outcome.answer || outcome.question > question))
  ));
  // With more comparisons, more differences look large by chance
  const minEvidence = Math.log((byPeople.length + byAnswers.length) / maxChanceOfFalseFinding);
  return [ byPeople, byAnswers ].flatMap(comparisons =>
    strongestFindings(comparisons.filter(({ evidence }) => evidence >= minEvidence)));
};
