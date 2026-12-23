import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Request } from 'express';

const mocks = vi.hoisted(() => ({
  'getSurvey': vi.fn(),
  'getTeam': vi.fn(),
  'getCurrentConfiguration': vi.fn(),
  'insertSubmission': vi.fn()
}));

vi.mock('../../../config/couch.config', () => ({
  'examsDB': { 'get': mocks.getSurvey },
  'submissionsDB': { 'insert': mocks.insertSubmission },
  'teamsDB': { 'get': mocks.getTeam }
}));
vi.mock('../../../services/config.service', () => ({ 'getCurrentConfiguration': mocks.getCurrentConfiguration }));

import { HttpError } from '../../../middleware/errors';
import { createPublicSurveySubmission, getPublicSurvey } from './surveys.service';

const answerShapes: Array<{ shape: string; value: unknown; answered: boolean }> = JSON.parse(
  readFileSync(join(__dirname, '../../../../../src/app/exams/exams-take/exam-answer.shapes.json'), 'utf8')
);

const well = { 'id': 'a', 'text': 'Well' };
const tap = { 'id': 'b', 'text': 'Tap' };

const publicSurvey = {
  '_id': 'survey-1',
  '_rev': '1-a',
  'name': 'Water access',
  'questions': [
    { 'body': 'Main water source?', 'type': 'select', 'choices': [ well, tap ], 'correctChoice': 'b', 'marks': 1 },
    { 'body': 'How many people live with you?', 'type': 'input' }
  ],
  'type': 'surveys',
  'teamId': 'team-1',
  'publicAccess': true
};

const request = (body?: object) => ({ 'params': { 'teamId': 'team-1', 'surveyId': 'survey-1' }, body }) as unknown as Request;

const response = () => {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
};

const openForm = async () => {
  const read = response();
  await getPublicSurvey(request(), read);
  return read.json.mock.calls[0][0].survey.questionsVersion;
};

describe('public surveys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSurvey.mockResolvedValue(publicSurvey);
    mocks.getTeam.mockResolvedValue({ '_id': 'team-1', 'name': 'Water committee' });
    mocks.getCurrentConfiguration.mockResolvedValue({ 'code': 'planet-1', 'parentCode': 'earth' });
  });

  it.each([
    { 'state': 'not public', 'override': { 'publicAccess': false } },
    { 'state': 'archived', 'override': { 'isArchived': true } },
    { 'state': 'from another team', 'override': { 'teamId': 'team-2' } }
  ])('hides a survey that is $state from reading and submitting', async ({ override }) => {
    mocks.getSurvey.mockResolvedValue({ ...publicSurvey, ...override });
    const read = response();
    const submit = response();

    await getPublicSurvey(request(), read);
    await createPublicSurveySubmission(request({ 'answers': [ tap, '4' ] }), submit);

    expect(read.status).toHaveBeenCalledWith(404);
    expect(submit.status).toHaveBeenCalledWith(404);
    expect(mocks.insertSubmission).not.toHaveBeenCalled();
  });

  it.each(answerShapes)('takes $shape as answered: $answered', async ({ value, answered }) => {
    mocks.insertSubmission.mockResolvedValue({ 'id': 'submission-1', 'rev': '1-a' });
    const res = response();

    await createPublicSurveySubmission(request({ 'questionsVersion': await openForm(), 'answers': [ value, '4' ] }), res);

    expect(res.status).toHaveBeenCalledWith(answered ? 201 : 400);
  });

  it.each([
    { 'sent': 'other', 'stored': 'other' },
    { 'sent': ' other ', 'stored': 'other' }
  ])('stores the respondent gender "$sent" as $stored', async ({ sent, stored }) => {
    mocks.insertSubmission.mockResolvedValue({ 'id': 'submission-1', 'rev': '1-a' });
    const questionsVersion = await openForm();
    const res = response();

    await createPublicSurveySubmission(request({ questionsVersion, 'answers': [ tap, '4' ], 'user': { 'gender': sent } }), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mocks.insertSubmission.mock.calls[0][0]).toMatchObject({ 'app': 'public-link', 'user': { 'gender': stored } });
  });

  it.each([ 'Other', 'nonbinary' ])('rejects the respondent gender "%s"', async (gender) => {
    const res = response();

    await createPublicSurveySubmission(request({ 'answers': [ tap, '4' ], 'user': { gender } }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.insertSubmission).not.toHaveBeenCalled();
  });

  it('rejects a choice answer with an empty selection', async () => {
    const questionsVersion = await openForm();
    const res = response();

    await createPublicSurveySubmission(request({ questionsVersion, 'answers': [ [ null ], '4' ] }), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mocks.insertSubmission).not.toHaveBeenCalled();
  });

  it('fails a submission without writing it when the planet configuration can\'t be read', async () => {
    mocks.getCurrentConfiguration.mockRejectedValue(new HttpError(503, 'The planet configuration could not be read'));
    const res = response();

    await expect(createPublicSurveySubmission(request({ 'answers': [ tap, '4' ] }), res)).rejects.toMatchObject({ 'statusCode': 503 });

    expect(res.status).not.toHaveBeenCalled();
    expect(mocks.insertSubmission).not.toHaveBeenCalled();
  });

  it.each([
    { 'edit': 'a reworded question', 'status': 409,
      'override': { 'questions': [ publicSurvey.questions[0], { 'body': 'How far is it, in minutes?', 'type': 'input' } ] } },
    { 'edit': 'a new name', 'status': 201, 'override': { 'name': 'Water access 2027' } }
  ])('answers $status to a form opened before $edit', async ({ override, status }) => {
    const questionsVersion = await openForm();
    mocks.getSurvey.mockResolvedValue({ ...publicSurvey, '_rev': '2-b', ...override });
    mocks.insertSubmission.mockResolvedValue({ 'id': 'submission-1', 'rev': '1-a' });
    const submit = response();

    await createPublicSurveySubmission(request({ questionsVersion, 'answers': [ tap, '4' ] }), submit);

    expect(submit.status).toHaveBeenCalledWith(status);
    expect(mocks.insertSubmission).toHaveBeenCalledTimes(status === 201 ? 1 : 0);
  });

  it('serves a public survey without its answer key', async () => {
    const res = response();

    await getPublicSurvey(request(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0].survey.questions).toEqual([
      { 'body': 'Main water source?', 'type': 'select', 'choices': [ well, tap ] },
      { 'body': 'How many people live with you?', 'type': 'input' }
    ]);
  });
});
