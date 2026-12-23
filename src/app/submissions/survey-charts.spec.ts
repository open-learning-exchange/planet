import { surveyCharts } from './survey-charts';
import { SurveyComparison, questionComparison } from './survey-comparison';

describe('surveyCharts compared by group', () => {
  const choices = (...texts: string[]) => texts.map(text => ({ id: text.toLowerCase(), text }));
  const questions = [
    { type: 'select', body: 'Age?', hasOtherOption: true, choices: choices('Young', 'Old') },
    { type: 'selectMultiple', body: 'Water?', choices: choices('Well', 'River') },
    { type: 'ratingScale', body: 'Roads?', scaleMax: 2, scaleLabels: [ 'Bad', 'Good' ] }
  ];
  const response = (team: string | null, age: any, water: string[], roads: string | null) =>
    ({ team, answers: [ { value: age }, { value: choices(...water) }, { value: roads } ] });
  const times = (count: number, submission: any) => Array.from({ length: count }, () => submission);
  const submissions = [
    ...times(16, response('a', { id: 'young', text: 'Joven' }, [ 'Well' ], '2')),
    ...times(4, response('a', 'Old', [ 'Well', 'River' ], null)),
    ...times(3, response('b', 'Someone else', [ 'River' ], '1')),
    ...times(2, response(null, '', [ 'River' ], '1'))
  ];
  const byTeam: SurveyComparison = {
    value: 'team', label: 'Team', groups: [ { key: 'a', label: 'Team A' }, { key: 'b', label: 'Team B' } ], keyOf: ({ team }) => team
  };

  it('shows each group\'s share of its own answers, its size, and the responses left out', () => {
    const { charts, notes } = surveyCharts(questions, submissions, byTeam);
    const [ , water, roads ] = charts.map(({ chart }) => chart);

    expect(water.datasets).toMatchObject([
      { label: 'Team A (20)', data: [ 100, 20 ], valueLabels: [ '100% (20)', '20% (4)' ] },
      { label: 'Team B (3, indicative)', data: [ 0, 100 ], valueLabels: [ '', '100% (3)' ] }
    ]);
    expect(roads.labels).toEqual([ [ '1 Bad' ], [ '2 Good' ] ]);
    expect(roads.datasets.map(({ label }) => label)).toEqual([ 'Team A (16) · mean 2', 'Team B (3, indicative) · mean 1' ]);
    expect(roads.summary).toBe('Compared by Team · Answered by 19 of 23');
    expect(notes).toEqual([ '2 of 25 responses belong to no group and are left out.' ]);
  });

  it('groups by a single choice however each app saved it, and leaves that question\'s own chart whole', () => {
    const byAge = questionComparison(questions[0], 0, '1: Age?');
    const [ age, water ] = surveyCharts(questions, submissions, byAge).charts.map(({ chart }) => chart);

    expect(age.type).toBe('doughnut');
    expect(water.datasets.map(({ label }) => label)).toEqual([ 'Young (16)', 'Old (4, indicative)', 'Other (3, indicative)' ]);
  });

  it('shortens long names in the drawn chart only, keeping them whole for the tooltip and the PDF tables', () => {
    const village = 'Residents who have access to the village well';
    const answer = 'We walk for more than an hour to the river and carry the water home by hand';
    const survey = [ questions[0], { type: 'selectMultiple', body: 'Water?', choices: choices(answer) } ];
    const { chart } = surveyCharts(survey, [ response('a', 'Old', [ answer ], '1') ], {
      ...byTeam, groups: [ { key: 'a', label: village } ]
    }).charts[1];
    const { title, label } = chart.options.plugins.tooltip.callbacks as any;

    expect(chart.datasets[0]).toMatchObject({
      label: 'Residents who have access to t... (1, indicative)', fullLabel: `${village} (1, indicative)`
    });
    expect(chart.fullLabels).toEqual([ answer ]);
    expect((chart.labels[0] as string[]).join(' ')).toBe(`${answer.slice(0, 60)}...`);
    expect(title([ { dataIndex: 0 } ]).join(' ')).toBe(answer);
    expect(label({ dataset: chart.datasets[0], dataIndex: 0 }).join(' ')).toBe(`${village} (1, indicative): 100% (1)`);
  });

  it('leaves out a response with several picks on the compared question', () => {
    const several = response('a', choices('Young', 'Old'), [ 'Well' ], '1');
    const { charts, notes } = surveyCharts(questions, [ ...submissions, several ], questionComparison(questions[0], 0, '1: Age?'));

    expect(charts[1].chart.datasets.map(({ label }) => label)).toEqual([ 'Young (16)', 'Old (4, indicative)', 'Other (3, indicative)' ]);
    expect(notes).toEqual([ '3 of 26 responses belong to no group and are left out.' ]);
  });

  it('keeps the largest groups when there are more than the chart has colors for', () => {
    const teams = Array.from({ length: 12 }, (_, index) => ({ key: `${index}`, label: `Team ${index}` }));
    const many = teams.flatMap(({ key }, index) => times(index + 1, response(key, 'Old', [ 'Well' ], '1')));
    const { charts, notes } = surveyCharts(questions, many, { ...byTeam, groups: teams });

    expect(charts[1].chart.datasets.map(({ label }) => label.split(' (')[0])).toEqual(teams.slice(2).map(({ label }) => label));
    expect(notes).toEqual([ 'Showing the 10 largest of 12 groups.', 'Responses in the other groups: 3.' ]);
  });
});
