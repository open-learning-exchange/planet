interface ProviderDefinition {
  label: string;
  api: 'responses' | 'chat-completions' | 'messages';
  baseURL?: string;
  silentThinking?: boolean;
  capabilities: { structuredOutput: boolean };
}

const providerRegistry = {
  'openai': { 'label': 'OpenAI', 'api': 'responses', 'capabilities': { 'structuredOutput': true } },
  'perplexity': {
    'label': 'Perplexity', 'api': 'chat-completions', 'baseURL': 'https://api.perplexity.ai',
    'capabilities': { 'structuredOutput': false }
  },
  'deepseek': {
    'label': 'DeepSeek', 'api': 'chat-completions', 'baseURL': 'https://api.deepseek.com',
    'capabilities': { 'structuredOutput': false }
  },
  'gemini': {
    'label': 'Gemini', 'api': 'chat-completions', 'baseURL': 'https://generativelanguage.googleapis.com/v1beta/openai/',
    'silentThinking': true, 'capabilities': { 'structuredOutput': false }
  },
  'anthropic': { 'label': 'Claude', 'api': 'messages', 'capabilities': { 'structuredOutput': false } }
} as const;

export type ProviderName = keyof typeof providerRegistry;
export const PROVIDER_REGISTRY: Record<ProviderName, ProviderDefinition> = providerRegistry;
export const PROVIDER_NAMES = Object.keys(PROVIDER_REGISTRY) as ProviderName[];
