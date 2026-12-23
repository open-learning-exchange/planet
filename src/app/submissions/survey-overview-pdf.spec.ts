import { SurveyOverview } from './survey-overview';
import { overviewPdfContent } from './survey-overview-pdf';

describe('overviewPdfContent', () => {
  const overview: SurveyOverview = {
    responses: 4, firstSubmitted: 1, lastSubmitted: 2, submitters: 2, withoutAccount: 1, teams: 0, withoutTeam: 4,
    sources: [ { label: 'Planet', count: 4 } ], ratingScales: [], topAnswers: []
  };
  const question = (index: number) => ({
    index, title: `${index + 1}: Color`, answered: 3, answers: [ { label: 'Blue', count: 2, percent: 66.7 } ]
  });
  const sections = (fields: Partial<SurveyOverview>) => overviewPdfContent({ ...overview, ...fields }, 'en-US').slice(1);

  it('prints only the totals when nothing was rated or chosen', () => {
    const [ totals, ...rest ] = overviewPdfContent(overview, 'en-US');

    expect(JSON.stringify(totals)).toContain('Responses without an account: 1');
    expect(JSON.stringify(totals)).not.toContain('Teams');
    expect(rest).toEqual([]);
  });

  it('prints every rating of a scale, past the five the screen starts with', () => {
    const ratings = Array.from({ length: 7 }, (_, index) => ({ index, label: `${index + 1}: Water`, answered: 4, mean: 2.5, width: 37.5 }));
    const [ { table } ] = sections({ ratingScales: [ { scaleMax: 5, ratings } ] });

    expect(table.body).toHaveLength(8);
    expect(table.body[1][2].text).toBe('2.50');
  });

  it('prints every choice question in full rows, saying when some people skipped one', () => {
    const [ { table } ] = sections({ topAnswers: [ 0, 1, 2, 3, 4 ].map(question) });

    expect(table.body.slice(1).map(row => row.length)).toEqual([ 4, 4 ]);
    expect(table.body[2].slice(1)).toEqual([ '', '', '' ]);
    expect(JSON.stringify(table.body[1][0])).toContain('Answered by 3 of 4');
    expect(JSON.stringify(table.body[1][0])).toContain('2 (66.7%)');
  });

  it('breaks a word too long for its column, which would push the other answers off the page', () => {
    const answers = [ 'community_health_worker_training', 'Lack of job opportunities' ].map(label => ({ label, count: 1, percent: 33.3 }));
    const [ { table } ] = sections({ topAnswers: [ { ...question(0), answers } ] });
    const labels = table.body[1][0].stack.filter(({ columns }) => columns).map(({ columns }) => columns[0].wordBreak);

    expect(labels).toEqual([ 'break-all', 'normal' ]);
  });
});
