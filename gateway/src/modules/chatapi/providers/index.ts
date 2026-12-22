import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

import { HttpError } from '../../../middleware/errors';
import { ProviderChatRequest, ProviderChatResult } from '../models/chat.model';
import { anthropicChat } from './anthropic.provider';
import { ProviderClient } from './clients';
import { geminiChat, GeminiClient } from './gemini.provider';
import { compatChat } from './openai-compat.provider';
import { openaiChat } from './openai.provider';
import { PROVIDER_REGISTRY } from './registry';

export async function runProviderChat(provider: ProviderClient, request: ProviderChatRequest): Promise<ProviderChatResult> {
  const { api, capabilities, label } = PROVIDER_REGISTRY[provider.name];
  if (request.jsonSchema && !capabilities.structuredOutput) {
    throw new HttpError(400, `${label} cannot return structured output`);
  }
  switch (api) {
  case 'messages':
    return anthropicChat(provider.client as Anthropic, request);
  case 'responses':
    return openaiChat(provider.client as OpenAI, request);
  case 'interactions':
    return geminiChat(provider.client as GeminiClient, request);
  default:
    return compatChat(provider.client as OpenAI, request);
  }
}
