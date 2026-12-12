import { generateText, Output, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import pRetry, { type Options } from 'p-retry';
import type { z } from 'zod';
import { getEnv } from '../../config/env.ts';
import { llmUsageLog } from '../../db/schema.ts';
import { getDrizzle } from '../../lib/db.ts';
import { logger } from '../../lib/logger.ts';
import { AppError } from '../../lib/errors.ts';
import * as queue from '../queue.ts';
import { getFallbackModelId, getModelId, resolveModelById } from './models.ts';
import type { AiModelId, AiModelRole } from './models.ts';
import { AiDecision, ResumeProfileExtraction } from './prompts.ts';

/** Tokens reserved before a call so concurrent requests cannot overspend the cap. */
const RESERVATION_TOKENS = 4_000;

/** `retries` counts attempts after the first call, so 2 gives three total calls. */
const RETRY_OPTIONS: Options = {
  retries: 2,
  minTimeout: 1_000,
  maxTimeout: 4_000,
  factor: 2,
  randomize: false,
  shouldRetry: ({ error }) => isRetryableModelError(error),
};

export interface GenerateOptions {
  /** Selects the configured model and the response contract for this call. */
  role: AiModelRole;
  prompt: string;
  userId: string;
  /** Base64 PNG screenshot, when the decision depends on the rendered page. */
  imageBase64?: string;
  /** Base64 PDF document, when the decision or extraction depends on a file. */
  pdfBase64?: string;
  /** Rules the page content cannot override. Sent as systemInstruction. */
  system?: string;
}

/**
 * Response contract per role: the parser is bound to the resolved mode, so a
 * decision response can never be parsed as an extraction (or vice versa).
 * Output.object makes the SDK validate provider output against the schema
 * (mismatch throws NoObjectGeneratedError; no output throws
 * NoOutputGeneratedError on access); safeParse below is defense-in-depth.
 * Provider strictness varies (e.g. OpenAI strict mode rejects optional
 * properties), so both contracts stay plain objects with optional fields.
 */
const ROLE_SCHEMAS = {
  decision: AiDecision,
  extraction: ResumeProfileExtraction,
} as const;

type ContentPart =
  { type: 'text'; text: string } | { type: 'file'; mediaType: string; data: string };

function buildContent(options: GenerateOptions): ContentPart[] {
  const content: ContentPart[] = [{ type: 'text', text: options.prompt }];
  if (options.imageBase64) {
    content.push({ type: 'file', mediaType: 'image/png', data: options.imageBase64 });
  }
  if (options.pdfBase64) {
    content.push({ type: 'file', mediaType: 'application/pdf', data: options.pdfBase64 });
  }
  return content;
}

/** Only transport and provider-capacity failures are worth replaying. */
function isRetryableModelError(error: Error): boolean {
  if (error instanceof AppError || error instanceof TypeError) {
    return !(error instanceof AppError);
  }
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  return typeof statusCode === 'number' && (statusCode === 429 || statusCode >= 500);
}

/**
 * Calls the configured model for the given role and returns schema-validated JSON.
 *
 * Budget is reserved atomically before the call (a single conditional UPDATE in
 * Postgres) and settled with the real usage afterwards, so parallel workers
 * cannot spend past the daily cap.
 *
 * Fallback policy (issue #108): same-model retries first; a configured
 * decision fallback runs once, only on transient provider failure — never on
 * parse or configuration errors. Fallback use is logged with requested and
 * effective models, and the usage log records the effective model.
 */
export async function generateJson<R extends AiModelRole>(
  options: Omit<GenerateOptions, 'role'> & { role: R },
): Promise<z.infer<(typeof ROLE_SCHEMAS)[R]>> {
  const schema = ROLE_SCHEMAS[options.role];
  if (!schema) {
    throw new AppError(
      500,
      'ai_unsupported_role',
      `Unsupported AI role: ${String(options.role)}. Use 'decision' or 'extraction'.`,
    );
  }
  const env = getEnv();
  const db = getDrizzle();
  const modelId = getModelId(options.role);

  const reserved = await queue.reserveLlmTokens(
    options.userId,
    RESERVATION_TOKENS,
    env.DAILY_TOKEN_BUDGET,
  );
  if (!reserved) {
    throw new AppError(429, 'budget_exceeded', 'Daily AI token budget exceeded.');
  }

  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let failedAttempts = 0;
  let effectiveModelId: AiModelId = modelId;

  // One provider attempt against an explicit model; failures still spend tokens.
  const callModel = async (requestedModelId: AiModelId) => {
    try {
      return await generateText({
        model: resolveModelById(requestedModelId),
        messages: [{ role: 'user', content: buildContent(options) }],
        ...(options.system ? { system: options.system } : {}),
        // schema is bound to options.role above; cast only collapses the union for the SDK.
        output: Output.object({ schema: schema as z.ZodTypeAny }),
      });
    } catch (error) {
      // A failed attempt still spends provider tokens; its reservation is charged below.
      failedAttempts += 1;
      throw error;
    }
  };

  try {
    let result: Awaited<ReturnType<typeof callModel>>;
    try {
      result = await pRetry(() => callModel(modelId), RETRY_OPTIONS);
    } catch (error) {
      // Parse-class failures never substitute models (issue #108). Only a
      // transient provider failure, after same-model retries, may fall back.
      if (NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error)) {
        throw error;
      }
      const fallbackModelId = getFallbackModelId(options.role);
      if (!fallbackModelId || fallbackModelId === modelId) throw error;
      logger.error('ai_fallback_used', {
        userId: options.userId,
        role: options.role,
        requestedModelId: modelId,
        effectiveModelId: fallbackModelId,
        reason: 'transient_provider_failure',
      });
      effectiveModelId = fallbackModelId;
      result = await callModel(fallbackModelId);
    }

    const usage = result.usage;
    promptTokens = usage?.inputTokens ?? 0;
    completionTokens = usage?.outputTokens ?? 0;
    totalTokens = usage?.totalTokens ?? promptTokens + completionTokens;

    // Accessing output throws NoOutputGeneratedError when the provider returned none.
    const output = result.output;
    if (!output) {
      logger.error('ai_empty_response', {
        userId: options.userId,
        role: options.role,
        modelId: effectiveModelId,
      });
      throw new AppError(502, 'ai_empty_response', 'AI returned an empty response.');
    }
    const parsed = schema.safeParse(output);
    if (!parsed.success) {
      logger.error('ai_invalid_response', {
        userId: options.userId,
        role: options.role,
        modelId: effectiveModelId,
        issues: parsed.error.issues,
      });
      throw new AppError(502, 'ai_invalid_response', 'AI returned an unexpected format.');
    }
    return parsed.data as z.infer<(typeof ROLE_SCHEMAS)[R]>;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (NoObjectGeneratedError.isInstance(error)) {
      // Malformed provider output, not a transport failure; never log the raw model text.
      logger.error('ai_invalid_response', {
        userId: options.userId,
        role: options.role,
        modelId: effectiveModelId,
        finishReason: error.finishReason,
      });
      throw new AppError(502, 'ai_invalid_response', 'AI returned an unexpected format.');
    }
    if (NoOutputGeneratedError.isInstance(error)) {
      logger.error('ai_empty_response', {
        userId: options.userId,
        role: options.role,
        modelId: effectiveModelId,
      });
      throw new AppError(502, 'ai_empty_response', 'AI returned an empty response.');
    }
    logger.error('ai_request_failed', {
      userId: options.userId,
      role: options.role,
      modelId: effectiveModelId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new AppError(502, 'ai_unavailable', 'AI provider is unavailable.');
  } finally {
    // Retried attempts are billed at their reservation; the log must match the counter.
    const chargedTokens = totalTokens + failedAttempts * RESERVATION_TOKENS;
    await queue.settleLlmTokens(options.userId, RESERVATION_TOKENS, chargedTokens);
    await db.insert(llmUsageLog).values({
      user_id: options.userId,
      model: effectiveModelId,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: chargedTokens,
    });
  }
}
