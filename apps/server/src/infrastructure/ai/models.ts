import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createProviderRegistry } from 'ai';
import { getEnv, type AiProvider } from '../../config/env.ts';

const env = getEnv();

const registry = createProviderRegistry({
  google: createGoogle({ apiKey: env.GEMINI_API_KEY }),
  openai: createOpenAI({ apiKey: env.OPENAI_API_KEY }),
  anthropic: createAnthropic({ apiKey: env.ANTHROPIC_API_KEY }),
});

const MODEL_ROLES = {
  decision: 'AI_DECISION_MODEL',
  extraction: 'AI_EXTRACTION_MODEL',
} as const;

export type AiModelRole = keyof typeof MODEL_ROLES;

export type AiModelId = `${AiProvider}:${string}`;

export function getModelId(role: AiModelRole): AiModelId {
  return getEnv()[MODEL_ROLES[role]] as AiModelId;
}

export function resolveModel(role: AiModelRole) {
  return registry.languageModel(getModelId(role));
}
