import { of, throwError } from 'rxjs';

import { SurveyAnalysis, SurveyAnalysisService, analysisGist, questionAnalyses, surveyAnalysisState } from './survey-analysis.service';

describe('SurveyAnalysisService', () => {
  let couchService: { gatewayGet: ReturnType<typeof vi.fn>, gatewayPost: ReturnType<typeof vi.fn> };
  let service: SurveyAnalysisService;

  beforeEach(() => {
    couchService = { gatewayGet: vi.fn(), gatewayPost: vi.fn().mockReturnValue(of({})) };
    service = new SurveyAnalysisService(couchService as any, 'en-US');
  });

  it('asks the gateway to analyse the counted answers, without the collector\'s age and gender, saying what it analysed', () => {
    const submissions = [
      { answers: [ { value: 'Well' } ], user: { age: 34, gender: 'female' }, lastUpdateTime: 30 },
      { answers: [ { value: 'Well' } ], lastUpdateTime: 50 },
      { answers: [], lastUpdateTime: 10 }
    ];

    const survey = { name: 'Water', questions: [ { body: 'Where from?', type: 'input' } ] };
    service.start('survey-1', 'team=t1', survey, submissions, { name: 'openai' }).subscribe();

    const [ url, { content, ...body } ] = couchService.gatewayPost.mock.calls[0];
    expect(url).toBe('/surveys/survey-1/analysis');
    expect(body).toEqual({ filter: 'team=t1', responses: 3, lastSubmissionTime: 50, aiProvider: { name: 'openai' } });
    expect(content).toContain('"answered":2,"skipped":1,"answers":[{"label":"Well","count":2}]');
    expect(content).toContain('in this language: American English');
    expect(content).not.toMatch(/"age"|"gender"|undefined/);
  });

  it('reads the analysis saved for the survey and filter through the gateway, and none when there is none', () => {
    const saved = { _id: 'survey-1:team=t1', status: 'done' };
    couchService.gatewayGet.mockReturnValueOnce(of(saved)).mockReturnValueOnce(throwError(() => ({ status: 404 })));
    const found = vi.fn();

    service.get('survey-1', 'team=t1').subscribe(found);
    service.get('survey-1', '').subscribe(found);

    expect(couchService.gatewayGet.mock.calls).toEqual([
      [ '/surveys/survey-1/analysis', { filter: 'team=t1' } ], [ '/surveys/survey-1/analysis', { filter: '' } ]
    ]);
    expect(found.mock.calls).toEqual([ [ saved ], [ undefined ] ]);
  });

  it('lines up the analysis with every question of the survey, whatever entries the model returned', () => {
    const questions = [ { body: 'One' }, { body: 'Two' }, { body: 'Three' } ];
    const result = {
      summary: '', correlations: '', recommendations: '', questions: [ { number: 3, analysis: 'Third' }, { number: 1, analysis: 'First' } ]
    };

    expect(questionAnalyses(questions, result).map(({ index, analysis }) => [ index, analysis ]))
      .toEqual([ [ 0, 'First' ], [ 1, undefined ], [ 2, 'Third' ] ]);
  });

  it('takes a question\'s gist from its first sentence, keeping the figures as written', () => {
    expect(analysisGist('**>50%** chose wells, and 3 # of them pay. Most walk.')).toBe('>50% chose wells, and 3 # of them pay.');
    expect(analysisGist('- **Farming** leads (41%)\n- Trading follows')).toBe('Farming leads (41%)');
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
