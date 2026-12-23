import { ChallengeTask } from '@shared/challenges/challenges.service';

export interface ChallengeRecipe {
  title: string;
  purpose: string;
  icon: string;
  tasks: Omit<ChallengeTask, 'id'>[];
}

export const CHALLENGE_RECIPES: ChallengeRecipe[] = [
  {
    title: $localize`Course and voices`,
    purpose: $localize`Join a course, share voices, answer its survey`,
    icon: 'forum',
    tasks: [
      { type: 'course_join', reward: 0 },
      { type: 'voice_post', reward: 2, countBy: 'day', maxCount: 5 },
      { type: 'survey_complete', reward: 1 }
    ]
  },
  {
    title: $localize`Getting started`,
    purpose: $localize`For new members finding their way`,
    icon: 'mood',
    tasks: [
      { type: 'login', reward: 2, countBy: 'day', requiredCount: 5, maxCount: 5 },
      { type: 'resource_open', reward: 1, requiredCount: 3, maxCount: 3 },
      { type: 'rating', reward: 1, maxCount: 1 }
    ]
  },
  {
    title: $localize`Course sprint`,
    purpose: $localize`Finish one course from start to test`,
    icon: 'directions_run',
    tasks: [
      { type: 'course_join', reward: 0 },
      { type: 'course_step', reward: 1, maxCount: 5 },
      { type: 'exam_pass', reward: 5 }
    ]
  },
  { title: $localize`Blank`, purpose: $localize`Add every task yourself`, icon: 'note_add', tasks: [] }
];
