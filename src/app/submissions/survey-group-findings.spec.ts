import { aggregateSurvey } from './survey-aggregates';
import { groupFindings, markCollected } from './survey-group-findings';

describe('survey group findings', () => {
  const select = (...texts: string[]) => ({ body: texts.join('/'), type: 'select', choices: texts.map(text => ({ id: text, text })) });
  const phone = select('Phone', 'No phone');
  const rating = { body: 'Rate', type: 'ratingScale', scaleMax: 5 };
  const responses = (times: number, fields: object, ...answers: string[]) => Array.from({ length: times }, () => ({
    user: {}, lastUpdateTime: new Date(2026, 5, 1).getTime(), answers: answers.map(value => value && { value }), ...fields
  }));
  const names = { water: 'Water', roads: 'Roads', oldRoads: 'Roads' };
  const findings = (questions: any[], submissions: any[]): any[] =>
    groupFindings(
      questions, aggregateSurvey(questions, submissions).questions, submissions,
      ({ team }) => ({ id: team ?? null, name: team && names[team] })
    );

  it('compares a gender with everyone else whose gender is known', () => {
    const women = { user: { gender: 'female' } };
    const men = { user: { gender: 'male' } };

    expect(findings([ phone ], [
      ...responses(20, women, 'No phone'), ...responses(5, women, 'Phone'), ...responses(5, women, ''),
      ...responses(5, men, 'No phone'), ...responses(20, men, 'Phone'), ...responses(40, {}, 'Phone')
    ])).toEqual([ {
      group: { gender: 'female' }, question: 1, answer: 'Phone',
      inGroup: { count: 5, of: 25, percent: 20 }, everyoneElse: { count: 20, of: 25, percent: 80 }
    } ]);
  });

  it('names the combined age and gender when the difference is strongest there', () => {
    const person = (gender: string, age: number) => ({ user: { gender, age } });

    const [ finding ] = findings([ phone ], [
      ...responses(20, person('female', 70), 'No phone'), ...responses(20, person('female', 25), 'Phone'),
      ...responses(20, person('male', 70), 'Phone'), ...responses(20, person('male', 25), 'Phone'),
      ...responses(3, person('male', 25), 'No phone')
    ]);

    expect(finding.group).toEqual({ gender: 'female', age: '60+' });
    expect(finding.inGroup).toMatchObject({ of: 20 });
  });

  it('keeps a difference of 100% against 0% between groups of people', () => {
    const person = (gender: string, age: number) => ({ user: { gender, age } });

    expect(findings([ phone ], [
      ...responses(30, person('female', 70), 'No phone'), ...responses(30, person('female', 25), 'Phone'),
      ...responses(30, person('male', 70), 'Phone'), ...responses(30, person('male', 25), 'Phone')
    ])).toEqual([ {
      group: { gender: 'female', age: '60+' }, question: 1, answer: 'Phone',
      inGroup: { count: 0, of: 30, percent: 0 }, everyoneElse: { count: 90, of: 90, percent: 100 }
    } ]);
  });

  it('uses an account\'s age and gender only when it sent one response, since a collector sends several', () => {
    const collected = [ ...responses(30, { user: { name: 'ann', gender: 'female' } }, 'No phone'),
      ...responses(30, { user: { name: 'bob', gender: 'male' } }, 'Phone') ];
    const individual = collected.map((submission, index) => ({ ...submission, user: { ...submission.user, name: `member${index}` } }));

    expect(findings([ phone ], markCollected(collected))).toEqual([]);
    expect(findings([ phone ], markCollected(individual))[0].group).toEqual({ gender: 'female' });
  });

  it('keeps two teams with the same name apart', () => {
    const [ finding ] = findings([ phone ], [
      ...responses(20, { team: 'roads' }, 'No phone'), ...responses(20, { team: 'oldRoads' }, 'Phone'), ...responses(20, {}, 'Phone')
    ]);

    expect(finding).toMatchObject({ group: { team: 'Roads' }, inGroup: { count: 0, of: 20 }, everyoneElse: { count: 40, of: 40 } });
  });

  it('leaves out a rating that nearly everyone gave the same', () => {
    expect(findings([ rating ], [
      ...responses(14, { team: 'water' }, '5'), ...responses(1, { team: 'water' }, '1'), ...responses(285, {}, '5')
    ])).toEqual([]);
  });

  it('judges how alike the ratings are by the people compared, not by those whose gender is unknown', () => {
    expect(findings([ rating ], [
      ...responses(14, { user: { gender: 'female' } }, '5'), ...responses(1, { user: { gender: 'female' } }, '4'),
      ...responses(270, { user: { gender: 'male' } }, '5'), ...responses(300, {}, '1')
    ])).toEqual([]);
  });

  it('leaves out a rare answer that a small group happened to choose more', () => {
    expect(findings([ phone ], [
      ...responses(3, { team: 'water' }, 'Phone'), ...responses(12, { team: 'water' }, 'No phone'),
      ...responses(12, {}, 'Phone'), ...responses(273, {}, 'No phone')
    ])).toEqual([]);
  });

  it('compares a team\'s mean rating with everyone else\'s, including responses without a team', () => {
    expect(findings([ rating ], [
      ...responses(20, { team: 'water' }, '1'), ...responses(10, { team: 'roads' }, '4'), ...responses(20, {}, '5')
    ])[0]).toEqual({
      group: { team: 'Water' }, question: 1, answer: undefined, inGroup: { mean: 1, of: 20 }, everyoneElse: { mean: 4.67, of: 30 }
    });
  });

  it('compares the people who chose an answer on other choice and rating questions', () => {
    const questions = [ rating, select('Farmer', 'Student'), phone ];

    expect(findings(questions, [
      ...responses(5, {}, '2', 'Farmer', 'Phone'), ...responses(35, {}, '1', 'Farmer', 'No phone'),
      ...responses(32, {}, '5', 'Student', 'Phone'), ...responses(8, {}, '4', 'Student', 'No phone')
    ])).toEqual(expect.arrayContaining([
      expect.objectContaining({ group: { question: 2, answer: 'Farmer' }, question: 1, inGroup: { mean: 1.13, of: 40 } }),
      expect.objectContaining({
        group: { question: 2, answer: 'Farmer' }, question: 3, answer: 'Phone',
        inGroup: { count: 5, of: 40, percent: 12.5 }, everyoneElse: { count: 32, of: 40, percent: 80 }
      })
    ]));
  });

  it('leaves out groups under 15, differences chance can explain and questions that ask the same thing', () => {
    const questions = [ select('Farmer', 'Student'), phone ];

    expect(findings(questions, [ ...responses(14, {}, 'Farmer', 'Phone'), ...responses(40, {}, 'Student', 'No phone') ])).toEqual([]);
    expect(findings(questions, [
      ...responses(12, {}, 'Farmer', 'Phone'), ...responses(8, {}, 'Farmer', 'No phone'),
      ...responses(8, {}, 'Student', 'Phone'), ...responses(12, {}, 'Student', 'No phone')
    ])).toEqual([]);
    expect(findings(questions, [ ...responses(20, {}, 'Farmer', 'Phone'), ...responses(20, {}, 'Student', 'No phone') ])).toEqual([]);
  });
});
