import { questionLabel } from './exams-question-list.component';

describe('questionLabel', () => {
  it('names a question by the last line of its body, without markdown or the author\'s own number', () => {
    expect(questionLabel('## Section 1. General Information\n### 1. Age')).toBe('Age');
    expect(questionLabel('How many people live in your **household**?')).toBe('How many people live in your household?');
    expect(questionLabel('What is C#, and what is 2*3?')).toBe('What is C#, and what is 2*3?');
    expect(questionLabel('2.5 litres of water')).toBe('2.5 litres of water');
  });
});
