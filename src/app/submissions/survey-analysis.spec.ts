import { surveyAnalysisPayload } from './survey-analysis';

describe('survey analysis payload', () => {
  const payloadOf = (questions: any[], submissions: any[]) =>
    surveyAnalysisPayload(
      { name: 'Survey', description: '', questions }, submissions.map(submission => ({ user: {}, ...submission })), () => ({ id: null })
    );
  const select = (...texts: string[]) => ({ body: texts.join('/'), type: 'select', choices: texts.map(text => ({ id: text, text })) });
  const pick = (text: string) => text && { value: { id: text, text } };

  it('sends counts, percentages of those who answered and skipped answers', () => {
    const questions = [ select('Yes', 'No'), { body: 'Rate', type: 'ratingScale', scaleMax: 3, scaleLabels: [ 'Bad', '', 'Good' ] } ];
    const submissions = [ [ pick('Yes'), { value: '3' } ], [ pick('Yes'), { value: '2' } ], [ pick('No') ], [] ]
      .map(answers => ({ answers }));

    const { respondents, questions: [ choice, rating ] }: any = payloadOf(questions, submissions);

    expect(respondents).toBe(4);
    expect(choice).toMatchObject({
      number: 1, answered: 3, skipped: 1,
      choices: [ { label: 'Yes', count: 2, percent: 66.7 }, { label: 'No', count: 1, percent: 33.3 } ]
    });
    expect(rating).toMatchObject({ number: 2, answered: 2, skipped: 2, mean: 2.5, scaleMax: 3 });
    expect(rating.choices.map(({ meaning }) => meaning)).toEqual([ 'Bad', undefined, 'Good' ]);
  });

  it('sends what respondents typed under Other', () => {
    const questions = [ { ...select('Yes'), hasOtherOption: true } ];
    const other = (text: string) => ({ answers: [ { value: { id: 'other', text, isOther: true } } ] });

    const submissions = [ other('Clean water'), other('Clean water'), { answers: [ { value: 'Roads' } ] } ];

    const [ choice ]: any[] = payloadOf(questions, submissions).questions;

    expect(choice.choices).toContainEqual({ label: 'Other', count: 3, percent: 100 });
    expect(choice.otherAnswers).toEqual([ { label: 'Clean water', count: 2 }, { label: 'Roads', count: 1 } ]);
  });

  it('caps the text answers, keeping repeated ones and an even sample of the rest', () => {
    const submissions = [ ...Array.from({ length: 250 }, (_, index) => `Answer ${index}`), 'Water', 'Water' ]
      .map(value => ({ answers: [ { value } ] }));

    const [ text ]: any[] = payloadOf([ { body: 'Need', type: 'input' } ], submissions).questions;

    expect(text).toMatchObject({ answered: 252, answersNotShown: 51 });
    expect(text.answers.length).toBe(200);
    expect(text.answers[0]).toEqual({ label: 'Water', count: 2 });
    expect(text.answers.filter(({ label }) => Number(label.split(' ')[1]) >= 125).length).toBe(99);
  });
});
