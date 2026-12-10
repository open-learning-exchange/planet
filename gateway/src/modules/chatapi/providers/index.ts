import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

import { ProviderChatRequest, ProviderChatResult } from '../models/chat.model';
import { anthropicChat } from './anthropic.provider';
import { ProviderClient } from './clients';
import { compatChat } from './openai-compat.provider';
import { openaiChat } from './openai.provider';
import { PROVIDER_REGISTRY } from './registry';

export function runProviderChat(provider: ProviderClient, request: ProviderChatRequest): Promise<ProviderChatResult> {
  switch (PROVIDER_REGISTRY[provider.name].api) {
  case 'messages':
    return anthropicChat(provider.client as Anthropic, request);
  case 'responses':
    return openaiChat(provider.client as OpenAI, request);
  default:
    return compatChat(provider.client as OpenAI, request);
  }
}
