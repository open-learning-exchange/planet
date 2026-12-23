import { FormControl } from '@angular/forms';

import { answerText, examAnswerValidator, isAnswered } from './exam-answer.helpers';
import answerShapes from './exam-answer.shapes.json';

describe('exam answer rules', () => {
  it.each(answerShapes)('judges and reads $shape', ({ value, answered, text }) => {
    expect(isAnswered(value)).toBe(answered);
    expect(examAnswerValidator(new FormControl(value))).toEqual(answered ? null : { required: true });
    expect(answerText(value)).toBe(text);
  });

  it('reads a question that was never reached as unanswered', () => {
    expect(isAnswered(undefined)).toBe(false);
    expect(answerText(undefined)).toBe('');
  });
});
