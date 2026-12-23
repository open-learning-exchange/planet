import { aggregateSurvey, answerMatcher, answerOptions, chartLabels, isChartable, percent } from './survey-aggregates';

describe('survey aggregates', () => {
  const answers = (...values: any[]) => ({ answers: values.map(value => value === undefined ? undefined : { value }) });

  it('counts a myPlanet Other answer, saved as the typed text alone, as Other', () => {
    const questions = [ { type: 'select', hasOtherOption: true, choices: [ { id: 'a', text: 'Yes' } ] } ];
    const submissions = [ answers({ id: 'other', text: 'Maybe', isOther: true }), answers('Maybe'), answers('Yes') ];

    expect(aggregateSurvey(questions, submissions).questions[0].counts)
      .toEqual([ { label: 'Yes', count: 1 }, { label: 'Other', count: 2 } ]);
  });

  it('counts translated answers by choice id', () => {
    const questions = [ { type: 'select', choices: [ { id: 'a', text: 'Yes' }, { id: 'b', text: 'No' } ] } ];
    const submissions = [ answers({ id: 'a', text: 'Sí' }), answers({ id: 'a', text: 'Sí' }), answers({ id: 'b', text: 'No' }) ];

    expect(aggregateSurvey(questions, submissions).questions[0].counts)
      .toEqual([ { label: 'Yes', count: 2 }, { label: 'No', count: 1 } ]);
  });

  it('counts a response once per bar and skips Other once the question drops it', () => {
    const questions = [ { type: 'selectMultiple', choices: [ { id: 'a', text: 'Red' }, { id: 'b', text: 'Red' } ] } ];
    const submissions = [ answers([ { id: 'a', text: 'Red' }, { id: 'b', text: 'Red' }, { id: 'other', text: 'Pink', isOther: true } ]) ];

    expect(aggregateSurvey(questions, submissions).questions[0])
      .toMatchObject({ counts: [ { label: 'Red', count: 1 } ], selections: 1, answered: 1 });
  });

  it('counts an answer saved before its question became multiple choice', () => {
    const questions = [ { type: 'selectMultiple', choices: [ { id: 'a', text: 'Red' }, { id: 'b', text: 'Blue' } ] } ];

    expect(aggregateSurvey(questions, [ answers({ id: 'b', text: 'Blue' }) ]).questions[0])
      .toMatchObject({ counts: [ { label: 'Red', count: 0 }, { label: 'Blue', count: 1 } ], answered: 1 });
  });

  it('counts multiple choice responses that answered, and their selections', () => {
    const questions = [ { type: 'input' }, { type: 'selectMultiple', choices: [ { id: 'a', text: 'Red' }, { id: 'b', text: 'Blue' } ] } ];
    const submissions = [
      answers('x', [ { id: 'a', text: 'Rojo' }, { id: 'b', text: 'Azul' } ]),
      answers('x', [ { id: 'b', text: 'Azul' } ]),
      answers('x', []),
      answers('x')
    ];

    const { respondents, questions: [ , colors ] } = aggregateSurvey(questions, submissions);

    expect(respondents).toBe(4);
    expect(colors).toMatchObject({ answered: 2, selections: 3, counts: [ { count: 1 }, { count: 2 } ] });
    expect(percent(1, 2)).toBe(50);
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(1, 0)).toBe(0);
    expect(percent(3, 2000)).toBe(0.2);
  });

  it('gives rating counts and a mean of the answers only', () => {
    const questions = [ { type: 'ratingScale', scaleMax: 3 }, { type: 'ratingScale', scaleMax: 3 } ];
    const submissions = [ answers('3', undefined), answers(2), answers(2), answers('7') ];

    const [ rated, skipped ] = aggregateSurvey(questions, submissions).questions;

    expect(rated).toMatchObject({
      answered: 3, mean: 2.33, counts: [ { label: '1', count: 0 }, { label: '2', count: 2 }, { label: '3', count: 1 } ]
    });
    expect(skipped).toMatchObject({ answered: 0, mean: null });
  });

  it('puts each point label under its number, wrapped, and leaves blank points bare', () => {
    const questions = [ { type: 'ratingScale', scaleMax: 3, scaleLabels: [ 'Not willing at all', '', 'Willing' ] } ];

    const [ rating ] = aggregateSurvey(questions, [ answers('1') ]).questions.filter(isChartable);

    expect(chartLabels(rating)).toEqual([ [ '1', 'Not willing', 'at all' ], '2', [ '3', 'Willing' ] ]);
  });

  it('matches a rating on its point, saved as text or a number, and shows the point label only in the option', () => {
    const question = { type: 'ratingScale', scaleMax: 3, scaleLabels: [ 'Poor', '', 'Good' ] };
    const matches = answerMatcher(question, [ '1', '3' ]);

    expect(answerOptions(question)).toEqual([ { id: '1', text: '1 Poor' }, { id: '2', text: '2' }, { id: '3', text: '3 Good' } ]);
    expect([ { value: '3' }, { value: 1 }, { value: '2' }, { value: '' }, undefined ].map(matches))
      .toEqual([ true, true, false, false, false ]);
  });

  it('groups text answers by identical text, most frequent first', () => {
    const submissions = [ answers('Water'), answers('Roads '), answers(' Water'), answers(''), answers(undefined) ];

    expect(aggregateSurvey([ { type: 'textarea' } ], submissions).questions[0])
      .toMatchObject({ answered: 3, counts: [ { label: 'Water', count: 2 }, { label: 'Roads', count: 1 } ] });
  });

  it('finds scorecards: two or more rating questions in a row on one scale', () => {
    const questions = [
      { type: 'ratingScale', scaleMax: 5 }, { type: 'ratingScale', scaleMax: 5 }, { type: 'ratingScale' },
      { type: 'input' }, { type: 'ratingScale' }, { type: 'ratingScale', scaleMax: 9 }
    ];

    expect(aggregateSurvey(questions, []).scorecards)
      .toEqual([ { scaleMax: 5, questions: [ 0, 1 ] }, { scaleMax: 9, questions: [ 4, 5 ] } ]);
  });
});
