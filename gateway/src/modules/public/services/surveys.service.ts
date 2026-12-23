import { createHash } from 'crypto';
import { Request, Response } from 'express';

import { examsDB, submissionsDB, teamsDB } from '../../../config/couch.config';
import { Configuration, getCurrentConfiguration } from '../../../services/config.service';

type TeamDoc = {
  _id: string;
  name: string;
  type?: string;
};

type SurveyDoc = {
  _id: string;
  _rev: string;
  name: string;
  description?: string;
  questions: any[];
  type: string;
  teamId: string;
  publicAccess?: boolean;
  isArchived?: boolean;
};

const PUBLIC_SURVEY_GENDER_VALUES = [ 'male', 'female', 'other' ] as const;
type GenderValue = typeof PUBLIC_SURVEY_GENDER_VALUES[number];

type PublicSubmissionPayload = {
  questionsVersion?: string;
  answers?: any[];
  user?: {
    age?: number;
    gender?: GenderValue;
  };
};

type StoredPublicAnswer = {
  value: any;
  mistakes: number;
  passed: boolean;
};

const PUBLIC_SURVEY_TYPES = new Set([ 'survey', 'surveys' ]);

const fetchDoc = async <T>(db: any, id: string): Promise<T | null> => {
  try {
    return await db.get(id) as T;
  } catch (error: any) {
    if (error?.statusCode === 404) {
      return null;
    }
    throw error;
  }
};

const isPublicSurvey = (survey: SurveyDoc | null, teamId: string): survey is SurveyDoc => !!survey &&
    PUBLIC_SURVEY_TYPES.has(survey.type) &&
    survey.teamId === teamId &&
    survey.publicAccess === true &&
    survey.isArchived !== true &&
    Array.isArray(survey.questions) &&
    survey.questions.length > 0;

const sanitizePublicQuestion = (question: any) => {
  const { correctChoice, marks, ...publicQuestion } = question || {};
  void correctChoice;
  void marks;
  return publicQuestion;
};

const getQuestionsVersion = (survey: SurveyDoc) => createHash('sha1').update(JSON.stringify(survey.questions)).digest('hex');

const sanitizePublicSurvey = (survey: SurveyDoc) => ({
  '_id': survey._id,
  'questionsVersion': getQuestionsVersion(survey),
  'name': survey.name,
  'description': survey.description || '',
  'questions': survey.questions.map((question) => sanitizePublicQuestion(question)),
  'type': 'survey'
});

const sanitizeSurveySnapshot = (survey: SurveyDoc) => ({
  '_id': survey._id,
  '_rev': survey._rev,
  'name': survey.name,
  'description': survey.description || '',
  'questions': survey.questions,
  'type': survey.type
});

const sanitizeTeam = (team: TeamDoc) => ({
  '_id': team._id,
  'name': team.name,
  'type': team.type || 'team'
});

const isValidAnswer = (answer: any): boolean => {
  if (Array.isArray(answer)) {
    return answer.length > 0 && answer.every(isValidAnswer);
  }
  const value = answer !== null && typeof answer === 'object' ? answer.text : answer;
  return typeof value === 'string' ? value.trim() !== '' : typeof value === 'number';
};

const normalizeAnswers = (answers: any[] = []): StoredPublicAnswer[] => answers.map((answer) => ({
  'value': answer,
  'mistakes': 0,
  'passed': isValidAnswer(answer)
}));

const getGenderValue = (gender: unknown): GenderValue | null => {
  if (typeof gender !== 'string') {
    return null;
  }

  const normalizedGender = gender.trim() as GenderValue;
  return PUBLIC_SURVEY_GENDER_VALUES.includes(normalizedGender) ? normalizedGender : null;
};

const validatePublicSubmissionUser = (user: PublicSubmissionPayload['user']) => {
  if (user === undefined) {
    return null;
  }

  if (!user || typeof user !== 'object' || Array.isArray(user)) {
    return 'user must be an object';
  }

  if ('age' in user && (typeof user.age !== 'number' || !Number.isInteger(user.age) || user.age < 1 || user.age > 130)) {
    return 'user.age must be an integer between 1 and 130';
  }

  if ('gender' in user && getGenderValue(user.gender) === null) {
    return 'user.gender must be male, female, or other';
  }

  return null;
};

const sanitizePublicSubmissionUser = (user: PublicSubmissionPayload['user']) => {
  if (!user) {
    return {};
  }

  const sanitizedUser: NonNullable<PublicSubmissionPayload['user']> = {};
  const age = user.age;
  const gender = getGenderValue(user.gender);

  if (typeof age === 'number') {
    sanitizedUser.age = age;
  }

  if (gender) {
    sanitizedUser.gender = gender;
  }

  return sanitizedUser;
};

const buildPublicSubmission = (
  survey: SurveyDoc,
  team: TeamDoc,
  payload: PublicSubmissionPayload,
  configuration: Configuration
) => {
  const now = Date.now();
  return {
    'parentId': survey._id,
    'parent': sanitizeSurveySnapshot(survey),
    'user': sanitizePublicSubmissionUser(payload.user),
    'type': 'survey',
    'answers': normalizeAnswers(payload.answers),
    'grade': 0,
    'status': 'complete',
    'team': sanitizeTeam(team),
    'app': 'public-link',
    'source': configuration.code,
    'parentCode': configuration.parentCode,
    'startTime': now,
    'lastUpdateTime': now
  };
};

export const getPublicSurvey = async (req: Request, res: Response) => {
  const { teamId, surveyId } = req.params as { teamId: string; surveyId: string };
  const [ survey, team ] = await Promise.all([
    fetchDoc<SurveyDoc>(examsDB, surveyId),
    fetchDoc<TeamDoc>(teamsDB, teamId)
  ]);

  if (!team || !isPublicSurvey(survey, teamId)) {
    return res.status(404).json({
      'error': 'Not Found',
      'message': 'Survey not found or not public'
    });
  }

  return res.status(200).json({
    'survey': sanitizePublicSurvey(survey),
    'team': sanitizeTeam(team)
  });
};

export const createPublicSurveySubmission = async (req: Request, res: Response) => {
  const { teamId, surveyId } = req.params as { teamId: string; surveyId: string };
  const payload = (req.body || {}) as PublicSubmissionPayload;
  const { answers } = payload;

  if (!Array.isArray(answers)) {
    return res.status(400).json({
      'error': 'Bad Request',
      'message': 'answers must be an array'
    });
  }

  const userValidationError = validatePublicSubmissionUser(payload.user);
  if (userValidationError) {
    return res.status(400).json({
      'error': 'Bad Request',
      'message': userValidationError
    });
  }

  const [ survey, team, configuration ] = await Promise.all([
    fetchDoc<SurveyDoc>(examsDB, surveyId),
    fetchDoc<TeamDoc>(teamsDB, teamId),
    getCurrentConfiguration()
  ]);

  if (!team || !isPublicSurvey(survey, teamId)) {
    return res.status(404).json({
      'error': 'Not Found',
      'message': 'Survey not found or not public'
    });
  }

  if (payload.questionsVersion !== getQuestionsVersion(survey)) {
    return res.status(409).json({
      'error': 'Conflict',
      'message': 'This survey has changed. Please reload the page.'
    });
  }

  if (answers.length !== survey.questions.length) {
    return res.status(400).json({
      'error': 'Bad Request',
      'message': 'answers must contain one entry per survey question'
    });
  }

  if (!answers.every((answer) => isValidAnswer(answer))) {
    return res.status(400).json({
      'error': 'Bad Request',
      'message': 'answers must include a response for each survey question'
    });
  }

  const submission = buildPublicSubmission(survey, team, payload, configuration);
  const response = await submissionsDB.insert(submission as any);

  return res.status(201).json({
    'status': 'Success',
    'id': response.id,
    'rev': response.rev
  });
};
