import { SurveyAnalysis, questionAnalyses, surveyAnalysisPayload, surveyAnalysisState } from './survey-analysis';

describe('survey analysis payload', () => {
  const payloadOf = (questions: any[], submissions: any[]) =>
    surveyAnalysisPayload({ name: 'Survey', description: '', questions }, submissions);
  const select = (...texts: string[]) => ({ body: texts.join('/'), type: 'select', choices: texts.map(text => ({ id: text, text })) });
  const pick = (text: string) => text && { value: { id: text, text } };
  const responses = (times: number, ...texts: string[]) => Array.from({ length: times }, () => ({ answers: texts.map(pick) }));

  it('sends counts, percentages of those who answered and skipped answers', () => {
    const questions = [ select('Yes', 'No'), { body: 'Rate', type: 'ratingScale', scaleMax: 3 } ];
    const submissions = [ [ pick('Yes'), { value: '3' } ], [ pick('Yes'), { value: '2' } ], [ pick('No') ], [] ]
      .map(answers => ({ answers }));

    const { respondents, questions: [ choice, rating ] } = payloadOf(questions, submissions);

    expect(respondents).toBe(4);
    expect(choice).toMatchObject({
      number: 1, answered: 3, skipped: 1,
      choices: [ { label: 'Yes', count: 2, percent: 66.7 }, { label: 'No', count: 1, percent: 33.3 } ]
    });
    expect(rating).toMatchObject({ number: 2, answered: 2, skipped: 2, mean: 2.5, scaleMax: 3 });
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

  it('links answers among those who answered both questions, against the rest', () => {
    const questions = [ select('Farmer', 'Student'), select('Phone', 'No phone') ];
    const submissions = [
      ...responses(5, 'Farmer', 'Phone'), ...responses(35, 'Farmer', 'No phone'),
      ...responses(32, 'Student', 'Phone'), ...responses(8, 'Student', 'No phone'), ...responses(10, 'Student', '')
    ];

    expect(payloadOf(questions, submissions).links).toEqual([ {
      question: 1, answer: 'Farmer', otherQuestion: 2, otherAnswer: 'No phone', both: 35, chose: 40, percent: 87.5, percentOfRest: 20
    } ]);
  });

  it('leaves out a difference that chance can explain', () => {
    const questions = [ select('Farmer', 'Student'), select('Phone', 'No phone') ];
    const submissions = [
      ...responses(5, 'Farmer', 'Phone'), ...responses(15, 'Farmer', 'No phone'),
      ...responses(16, 'Student', 'Phone'), ...responses(4, 'Student', 'No phone')
    ];

    expect(payloadOf(questions, submissions).links).toEqual([]);
  });

  it('leaves out links between small groups and answers that always come together', () => {
    const questions = [ select('Yes', 'No'), select('Own', 'None') ];
    const linksOf = (submissions: any[]) => payloadOf(questions, submissions).links;

    expect(linksOf([ ...responses(14, 'Yes', 'Own'), ...responses(20, 'No', 'None'), ...responses(5, 'No', 'Own') ])).toEqual([]);
    expect(linksOf([ ...responses(20, 'Yes', 'Own'), ...responses(20, 'No', 'None') ])).toEqual([]);
  });
});

describe('saved survey analysis', () => {
  it('lines up the analysis with every question of the survey, whatever entries the model returned', () => {
    const questions = [ { body: 'One' }, { body: 'Two' }, { body: 'Three' } ];
    const result = {
      summary: '', correlations: '', recommendations: '', questions: [ { number: 3, analysis: 'Third' }, { number: 1, analysis: 'First' } ]
    };

    expect(questionAnalyses(questions, result).map(({ index, analysis }) => [ index, analysis ]))
      .toEqual([ [ 0, 'First' ], [ 1, undefined ], [ 2, 'Third' ] ]);
  });

  describe('the state of a saved analysis', () => {
    const submissions = [ { lastUpdateTime: 40 }, { lastUpdateTime: 70 } ];
    const done = { status: 'done', responses: 2, lastSubmissionTime: 70, analysis: {} } as SurveyAnalysis;

    it('is current while the responses shown are the ones analysed', () => {
      expect(surveyAnalysisState(done, submissions)).toBe('current');
    });

    it('is out of date once a response is added, removed or edited', () => {
      expect(surveyAnalysisState(done, [ ...submissions, { lastUpdateTime: 20 } ])).toBe('outdated');
      expect(surveyAnalysisState(done, submissions.slice(0, 1))).toBe('outdated');
      expect(surveyAnalysisState(done, [ submissions[0], { lastUpdateTime: 90 } ])).toBe('outdated');
    });

    it('shows a run going or failed, over the analysis it keeps', () => {
      expect(surveyAnalysisState({ ...done, status: 'running' }, submissions)).toBe('running');
      expect(surveyAnalysisState({ ...done, status: 'failed' }, submissions)).toBe('failed');
    });

    it('says when there is none yet', () => {
      expect(surveyAnalysisState(undefined, submissions)).toBe('none');
      expect(surveyAnalysisState({ ...done, analysis: undefined }, submissions)).toBe('none');
    });
  });
});
