import { examsDB, surveyAnalysesDB } from '../../../config/couch.config';
import { isManager, SessionInfo } from '../../../middleware/auth';
import { HttpError, toHttpError } from '../../../middleware/errors';
import { AIProvider } from '../../chatapi/models/chat.model';
import { providerClient, ProviderClient } from '../../chatapi/providers/clients';
import { PROVIDER_REGISTRY } from '../../chatapi/providers/registry';
import { memberTeamIds } from '../../chatapi/services/share.service';
import { isPlainDocId } from '../../chatapi/utils/db.utils';
import { aiChat } from '../../chatapi/utils/chat-helpers.utils';

interface AnalysisRequest {
  filter?: unknown;
  responses?: unknown;
  lastSubmissionTime?: unknown;
  content?: unknown;
  aiProvider?: AIProvider;
}

interface SurveyAnalysis {
  _id: string;
  _rev?: string;
  surveyId: string;
  filter: string;
  status: 'running' | 'done' | 'failed';
  startedAt: number;
  startedBy: string;
  provider: string;
  error?: string;
  analysis?: unknown;
  responses?: number;
  lastSubmissionTime?: number;
  completedAt?: number;
  analysedBy?: string;
  model?: string;
}

const MAX_FILTER_LENGTH = 2000;

const markdown = { 'type': 'string' };
const ANALYSIS_SCHEMA = {
  'name': 'survey_analysis',
  'schema': {
    'type': 'object',
    'additionalProperties': false,
    'required': [ 'summary', 'questions', 'correlations', 'recommendations' ],
    'properties': {
      'summary': markdown,
      'questions': {
        'type': 'array',
        'items': {
          'type': 'object',
          'additionalProperties': false,
          'required': [ 'number', 'analysis' ],
          'properties': { 'number': { 'type': 'integer' }, 'analysis': markdown }
        }
      },
      'correlations': markdown,
      'recommendations': markdown
    }
  }
};

export const surveyAnalysisId = (surveyId: string, filter: string) => `${surveyId}:${filter}`;

const runs = new Set<string>();

function checkSurvey(surveyId: string, filter: unknown): asserts filter is string {
  if (!isPlainDocId(surveyId)) {
    throw new HttpError(400, 'The survey id is not valid');
  }
  if (typeof filter !== 'string' || filter.length > MAX_FILTER_LENGTH) {
    throw new HttpError(400, '"filter" must be the results page\'s filter query');
  }
}

function checkRequest({ responses, lastSubmissionTime, content }: AnalysisRequest) {
  if (!Number.isInteger(responses) || (responses as number) < 1 || typeof lastSubmissionTime !== 'number') {
    throw new HttpError(400, '"responses" and "lastSubmissionTime" must describe the responses analysed');
  }
  if (!content || typeof content !== 'string') {
    throw new HttpError(400, '"content" must be a non-empty string');
  }
}

// The gateway reads and saves as CouchDB admin, so it checks what the results page's routes allow:
// managers, or the survey's team on its own page, which counts only the team's responses
async function checkAccess(surveyId: string, filter: string, session: SessionInfo) {
  if (isManager(session)) {
    return;
  }
  if (filter !== 'scope=team' && !filter.startsWith('scope=team&')) {
    throw new HttpError(403, 'Only managers can see or run the analysis of every team\'s responses');
  }
  const survey: any = await examsDB.get(surveyId).catch(() => undefined);
  if (!survey?.teamId || !(await memberTeamIds(session)).has(survey.teamId)) {
    throw new HttpError(403, 'Only managers and the survey\'s team can see or run its analysis');
  }
}

async function stored(id: string): Promise<SurveyAnalysis | undefined> {
  return surveyAnalysesDB.get(id).catch((error) => {
    if (error?.statusCode === 404) {
      return undefined;
    }
    throw error;
  }) as Promise<SurveyAnalysis | undefined>;
}

async function update(id: string, changes: Partial<SurveyAnalysis>) {
  await surveyAnalysesDB.insert({ ...await stored(id), ...changes });
}

function parseAnalysis(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, 'The AI analysis was cut off before it finished');
  }
}

// A failed run keeps the last finished analysis, so the page and the PDF still have it
async function runAnalysis(provider: ProviderClient, request: AnalysisRequest, running: SurveyAnalysis) {
  try {
    const content = request.content as string;
    // Streamed so the deadline restarts while the model writes; nobody is listening, the result is saved
    const { text } = await aiChat([ { 'role': 'user', content } ], provider, '', '', () => undefined, true, ANALYSIS_SCHEMA);
    await update(running._id, {
      'status': 'done', 'error': undefined, 'analysis': parseAnalysis(text), 'responses': request.responses as number,
      'lastSubmissionTime': request.lastSubmissionTime as number, 'completedAt': Date.now(), 'analysedBy': running.startedBy,
      'model': provider.model
    });
  } catch (error) {
    await update(running._id, { 'status': 'failed', 'error': toHttpError(error).message });
  } finally {
    runs.delete(running._id);
  }
}

export async function getSurveyAnalysis(surveyId: string, filter: unknown, session: SessionInfo): Promise<SurveyAnalysis> {
  checkSurvey(surveyId, filter);
  await checkAccess(surveyId, filter, session);
  const analysis = await stored(surveyAnalysisId(surveyId, filter));
  if (!analysis) {
    throw new HttpError(404, 'No AI analysis of these responses yet');
  }
  // Runs live in this process: one still marked running here was cut off by a restart
  return analysis.status === 'running' && !runs.has(analysis._id) ?
    { ...analysis, 'status': 'failed', 'error': 'The gateway restarted before the analysis finished' } :
    analysis;
}

export async function startSurveyAnalysis(surveyId: string, request: AnalysisRequest, session: SessionInfo): Promise<SurveyAnalysis> {
  const { filter } = request;
  checkSurvey(surveyId, filter);
  checkRequest(request);
  await checkAccess(surveyId, filter, session);
  const provider = await providerClient(request.aiProvider);
  const { label, capabilities } = PROVIDER_REGISTRY[provider.name];
  if (!capabilities.structuredOutput) {
    throw new HttpError(400, `${label} cannot analyse surveys; choose OpenAI or Claude`);
  }
  const id = surveyAnalysisId(surveyId, filter);
  if (runs.has(id)) {
    throw new HttpError(409, 'These responses are already being analysed');
  }
  runs.add(id);
  const running: SurveyAnalysis = await stored(id).then(async (previous) => {
    const doc: SurveyAnalysis = {
      ...previous, '_id': id, surveyId, filter, 'status': 'running', 'error': undefined,
      'startedAt': Date.now(), 'startedBy': session.name, 'provider': provider.name
    };
    await surveyAnalysesDB.insert(doc);
    return doc;
  }).catch((error) => {
    runs.delete(id);
    throw error;
  });
  runAnalysis(provider, request, running).catch((error) => {
    console.error(`Survey analysis ${id} could not be saved: ${error}`); // eslint-disable-line no-console
  });
  return running;
}
