import { styleVariables } from '@shared/utils';

import { choiceOptions, choicePicker } from './survey-aggregates';

export interface SurveyComparison {
  value: string;
  label: string;
  question?: number;
  groups: { key: string, label: string }[];
  keyOf: (submission: any) => string | null | undefined;
}

export interface SurveyGroup {
  label: string;
  submissions: any[];
}

const maxGroups = styleVariables.chartPalette.length;

export const questionComparison = (question, index: number, label: string): SurveyComparison => {
  const pick = choicePicker(question);
  const texts = new Set(choiceOptions(question).map(({ text }) => text));
  return {
    value: `q${index + 1}`, label, question: index,
    groups: [ ...texts ].map(text => ({ key: text, label: text })),
    keyOf: submission => {
      const picked = pick(submission.answers[index]);
      return picked.length === 1 ? picked[0] : null;
    }
  };
};

export const surveyGroups = (submissions: any[], { groups, keyOf }: SurveyComparison): { groups: SurveyGroup[], notes: string[] } => {
  const keys = submissions.map(keyOf);
  const answered = groups
    .map(({ key, label }) => ({ label, submissions: submissions.filter((_, index) => keys[index] === key) }))
    .filter(group => group.submissions.length);
  const largest = [ ...answered ].sort((a, b) => b.submissions.length - a.submissions.length).slice(0, maxGroups);
  const sizeOf = (some: SurveyGroup[]) => some.reduce((total, group) => total + group.submissions.length, 0);
  const ungrouped = submissions.length - sizeOf(answered);
  const inSmallerGroups = sizeOf(answered) - sizeOf(largest);
  return {
    groups: answered.filter(group => largest.includes(group)),
    notes: [
      ...(ungrouped ?
        [ $localize`${ungrouped}:count: of ${submissions.length}:total: responses belong to no group and are left out.` ] : []),
      ...(answered.length > maxGroups ? [
        $localize`Showing the ${maxGroups}:shown: largest of ${answered.length}:total: groups.`,
        $localize`Responses in the other groups: ${inSmallerGroups}:count:.`
      ] : [])
    ]
  };
};
