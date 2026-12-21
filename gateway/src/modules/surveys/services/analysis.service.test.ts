import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '../../../middleware/errors';

const mocks = vi.hoisted(() => ({
  'getSurvey': vi.fn(),
  'getAnalysis': vi.fn(),
  'insert': vi.fn(),
  'providerClient': vi.fn(),
  'aiChat': vi.fn(),
  'memberTeamIds': vi.fn()
}));

vi.mock('../../../config/couch.config', () => ({
  'examsDB': { 'get': mocks.getSurvey },
  'surveyAnalysesDB': { 'get': mocks.getAnalysis, 'insert': mocks.insert }
}));
vi.mock('../../chatapi/providers/clients', () => ({ 'providerClient': mocks.providerClient }));
vi.mock('../../chatapi/utils/chat-helpers.utils', () => ({ 'aiChat': mocks.aiChat }));
vi.mock('../../chatapi/services/share.service', () => ({ 'memberTeamIds': mocks.memberTeamIds }));

import { getSurveyAnalysis, startSurveyAnalysis } from './analysis.service';

const manager = { 'name': 'admin', 'roles': [ 'manager' ] };
const learner = { 'name': 'amara', 'roles': [ 'learner' ] };
const request = { 'filter': 'from=2026-12-01&team=team-1', 'responses': 12, 'lastSubmissionTime': 500, 'content': 'Analyse this' };
const result = {
  'summary': 'Water is the main need',
  'questions': [ { 'number': 1, 'analysis': 'Most chose wells' } ],
  'correlations': '',
  'recommendations': ''
};
const notFound = Object.assign(new Error('missing'), { 'statusCode': 404 });
const savedDocs = () => mocks.insert.mock.calls.map(([ doc ]) => doc);

describe('survey analysis', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.providerClient.mockResolvedValue({ 'name': 'openai', 'model': 'gpt-test' });
    mocks.getAnalysis.mockRejectedValue(notFound);
    mocks.insert.mockResolvedValue({ 'rev': '1-a' });
    mocks.aiChat.mockResolvedValue({ 'text': JSON.stringify(result), 'citations': [] });
    mocks.memberTeamIds.mockResolvedValue(new Set([ 'team-1' ]));
  });

  it('saves the run as running at once, then its analysis, streamed so the deadline restarts while the model writes', async () => {
    const running = await startSurveyAnalysis('survey-1', request, manager);

    expect(running).toMatchObject({
      '_id': 'survey-1:from=2026-12-01&team=team-1', 'surveyId': 'survey-1', 'status': 'running', 'startedBy': 'admin', 'provider': 'openai'
    });
    await vi.waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(2));
    expect(savedDocs()[1]).toMatchObject({
      'status': 'done', 'analysis': result, 'responses': 12, 'lastSubmissionTime': 500, 'completedAt': expect.any(Number),
      'analysedBy': 'admin', 'model': 'gpt-test'
    });
    const [ messages, , instructions, , sendFrame, oneShot, schema ] = mocks.aiChat.mock.calls[0];
    expect(messages).toEqual([ { 'role': 'user', 'content': 'Analyse this' } ]);
    expect([ instructions, typeof sendFrame, oneShot, schema.name ]).toEqual([ '', 'function', true, 'survey_analysis' ]);
  });

  it('keeps the last finished analysis through a rerun that fails, with why it failed', async () => {
    const previous = { '_id': 'survey-1:', '_rev': '3-c', 'status': 'done', 'analysis': result, 'responses': 10, 'analysedBy': 'amara' };
    mocks.getAnalysis.mockResolvedValue(previous);
    mocks.aiChat.mockRejectedValueOnce(new HttpError(504, 'The AI provider took too long to answer'));

    await startSurveyAnalysis('survey-1', { ...request, 'filter': '' }, manager);

    await vi.waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(2));
    expect(savedDocs()).toEqual([
      expect.objectContaining({ ...previous, 'status': 'running', 'startedBy': 'admin' }),
      expect.objectContaining({ ...previous, 'status': 'failed', 'error': 'The AI provider took too long to answer' })
    ]);
  });

  it('says a run was cut off when the answer is not whole JSON', async () => {
    mocks.aiChat.mockResolvedValueOnce({ 'text': '{"summary": "Water is', 'citations': [] });

    await startSurveyAnalysis('survey-1', request, manager);

    await vi.waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(2));
    expect(savedDocs()[1]).toMatchObject({ 'status': 'failed', 'error': 'The AI analysis was cut off before it finished' });
  });

  it('runs one analysis of the same responses at a time', async () => {
    let finish: (answer: unknown) => void = () => undefined;
    mocks.aiChat.mockReturnValueOnce(new Promise((resolve) => {
      finish = resolve;
    }));

    await startSurveyAnalysis('survey-1', request, manager);
    await expect(startSurveyAnalysis('survey-1', request, manager)).rejects.toMatchObject({ 'statusCode': 409 });
    await expect(startSurveyAnalysis('survey-1', { ...request, 'filter': '' }, manager)).resolves.toMatchObject({ 'status': 'running' });
    finish({ 'text': JSON.stringify(result), 'citations': [] });

    await vi.waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(4));
    await expect(startSurveyAnalysis('survey-1', request, manager)).resolves.toMatchObject({ 'status': 'running' });
  });

  it('reads an analysis for the same audience, and reports a run this gateway is not doing as cut off by a restart', async () => {
    mocks.getAnalysis.mockResolvedValueOnce({ '_id': 'survey-1:', 'status': 'running', 'analysis': result });
    mocks.getSurvey.mockResolvedValue({ '_id': 'survey-1', 'teamId': 'team-2' });

    await expect(getSurveyAnalysis('survey-1', '', manager)).resolves.toMatchObject({
      'status': 'failed', 'error': 'The gateway restarted before the analysis finished', 'analysis': result
    });
    await expect(getSurveyAnalysis('survey-1', '', manager)).rejects.toMatchObject({ 'statusCode': 404 });
    await expect(getSurveyAnalysis('survey-1', 'scope=team', learner)).rejects.toMatchObject({ 'statusCode': 403 });
    await expect(getSurveyAnalysis('survey-1', [ 'a', 'b' ], manager)).rejects.toMatchObject({ 'statusCode': 400 });
  });

  it('lets a member of the survey\'s team run it on the team\'s page, and nobody else who is not a manager', async () => {
    mocks.getSurvey.mockResolvedValueOnce({ '_id': 'survey-1', 'teamId': 'team-1' })
      .mockResolvedValueOnce({ '_id': 'survey-2', 'teamId': 'team-2' })
      .mockResolvedValueOnce({ '_id': 'survey-3' })
      .mockRejectedValueOnce(notFound);

    const teamPage = { ...request, 'filter': 'scope=team&from=2026-12-01' };

    await expect(startSurveyAnalysis('survey-1', teamPage, learner)).resolves.toMatchObject({ 'status': 'running' });
    for (const surveyId of [ 'survey-2', 'survey-3', 'survey-4' ]) {
      await expect(startSurveyAnalysis(surveyId, teamPage, learner)).rejects.toMatchObject({ 'statusCode': 403 });
    }
    for (const filter of [ '', 'from=2026-12-01', 'scope=teams' ]) {
      await expect(startSurveyAnalysis('survey-1', { ...request, filter }, learner)).rejects.toMatchObject({ 'statusCode': 403 });
      await expect(getSurveyAnalysis('survey-1', filter, learner)).rejects.toMatchObject({ 'statusCode': 403 });
    }
    expect(mocks.getSurvey).toHaveBeenCalledTimes(4);
    expect(mocks.providerClient).toHaveBeenCalledOnce();
  });

  it('refuses a provider without structured output before saving or calling it', async () => {
    mocks.providerClient.mockResolvedValue({ 'name': 'deepseek', 'model': 'deepseek-test' });

    await expect(startSurveyAnalysis('survey-1', request, manager)).rejects.toMatchObject({
      'statusCode': 400, 'message': 'DeepSeek cannot analyse surveys; choose OpenAI or Claude'
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.aiChat).not.toHaveBeenCalled();
  });

  it('refuses a request that does not say what it analyses', async () => {
    const refused = [
      [ '_design', request ],
      [ 'survey-1', { ...request, 'filter': undefined } ],
      [ 'survey-1', { ...request, 'responses': 0 } ],
      [ 'survey-1', { ...request, 'lastSubmissionTime': '500' } ],
      [ 'survey-1', { ...request, 'content': '' } ]
    ] as const;
    for (const [ surveyId, body ] of refused) {
      await expect(startSurveyAnalysis(surveyId, body, manager)).rejects.toMatchObject({ 'statusCode': 400 });
    }
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
