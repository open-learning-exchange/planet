import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

import { HttpError } from '../../../middleware/errors';
import { getConfiguration } from '../../../services/config.service';
import { getKeys } from '../../../services/keys.service';
import { AIProvider, ProviderStatus } from '../models/chat.model';
import { GeminiClient, geminiModel } from './gemini.provider';
import { PROVIDER_NAMES, PROVIDER_REGISTRY, ProviderName } from './registry';

export interface ProviderClient {
  name: ProviderName;
  client: OpenAI | Anthropic | GeminiClient;
  model: string;
}

const MODEL_CHECK_MS = 60 * 60 * 1000;
const MODEL_CHECK_TIMEOUT_MS = 10000;
const modelChecks = new Map<string, { gone: boolean; checkedAt: number }>();

async function providerSettings() {
  const [ keys, { models } ] = await Promise.all([ getKeys('ai'), getConfiguration() ]);
  return { keys, models, 'configured': (name: ProviderName) => !!keys[name] && !!models[name] };
}

export async function listProviders(): Promise<ProviderStatus[]> {
  const { configured } = await providerSettings();
  return PROVIDER_NAMES.map((name) => ({ name, 'label': PROVIDER_REGISTRY[name].label, 'configured': configured(name) }));
}

const createClient = (name: ProviderName, apiKey: string): ProviderClient['client'] => {
  const { api, baseURL } = PROVIDER_REGISTRY[name];
  switch (api) {
  case 'messages':
    return new Anthropic({ apiKey });
  case 'interactions':
    return { apiKey };
  default:
    return new OpenAI({ apiKey, baseURL });
  }
};

const retrieveModel = ({ name, client, model }: ProviderClient): Promise<unknown> => {
  if (PROVIDER_REGISTRY[name].api === 'interactions') {
    return geminiModel(client as GeminiClient, model, AbortSignal.timeout(MODEL_CHECK_TIMEOUT_MS));
  }
  return (client as OpenAI | Anthropic).withOptions({ 'timeout': MODEL_CHECK_TIMEOUT_MS, 'maxRetries': 0 }).models.retrieve(model);
};

export async function providerClient(aiProvider?: AIProvider): Promise<ProviderClient> {
  if (aiProvider && !PROVIDER_NAMES.includes(aiProvider.name)) {
    throw new HttpError(400, '"aiProvider.name" must name a supported AI provider');
  }
  const { keys, models, configured } = await providerSettings();
  const name = aiProvider?.name ?? PROVIDER_NAMES.find(configured);
  if (!name) {
    throw new HttpError(503, 'No AI provider is configured on this planet');
  }
  if (!configured(name)) {
    throw new HttpError(503, `${PROVIDER_REGISTRY[name].label} is not configured on this planet`);
  }
  return { name, 'client': createClient(name, keys[name]), 'model': models[name] };
}

export async function isModelGone(provider: ProviderClient): Promise<boolean> {
  const key = `${provider.name}/${provider.model}`;
  const known = modelChecks.get(key);
  if (known && Date.now() - known.checkedAt < MODEL_CHECK_MS) {
    return known.gone;
  }
  const gone = await retrieveModel(provider).then(() => false, (error) => {
    if (error?.status !== 404) {
      throw error;
    }
    return true;
  });
  modelChecks.set(key, { gone, 'checkedAt': Date.now() });
  return gone;
}
