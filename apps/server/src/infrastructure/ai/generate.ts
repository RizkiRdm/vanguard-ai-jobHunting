import { generateText, Output } from 'ai';
import pRetry, { type Options } from 'p-retry';
import type { z } from 'zod';
import { getEnv } from '../../config/env.ts';
import { llmUsageLog } from '../../db/schema.ts';
import { getDrizzle } from '../../lib/db.ts';
import { logger } from '../../lib/logger.ts';
import { AppError } from '../../lib/errors.ts';
import * as queue from '../queue.ts';
import { getModelId, resolveModel } from './models.ts';
import type { AiModelRole } from './models.ts';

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

export interface GenerateOptions<T extends z.ZodTypeAny> {
  /** Selects which configured model handles this call. */
  role: AiModelRole;
  prompt: string;
  userId: string;
  schema: T;
  /** Base64 PNG screenshot, when the decision depends on the rendered page. */
  imageBase64?: string;
  /** Base64 PDF document, when the decision or extraction depends on a file. */
  pdfBase64?: string;
  /** Rules the page content cannot override. Sent as systemInstruction. */
  system?: string;
}

type ContentPart =
  { type: 'text'; text: string } | { type: 'file'; mediaType: string; data: string };

function buildContent(options: GenerateOptions<z.ZodTypeAny>): ContentPart[] {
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
 */
export async function generateJson<T extends z.ZodTypeAny>(
  options: GenerateOptions<T>,
): Promise<z.infer<T>> {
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

  try {
    const result = await pRetry(async () => {
      try {
        return await generateText({
          model: resolveModel(options.role),
          messages: [{ role: 'user', content: buildContent(options) }],
          ...(options.system ? { system: options.system } : {}),
          output: Output.object({ schema: options.schema }),
        });
      } catch (error) {
        // A failed attempt still spends provider tokens; its reservation is charged below.
        failedAttempts += 1;
        throw error;
      }
    }, RETRY_OPTIONS);

    const usage = result.usage;
    promptTokens = usage?.inputTokens ?? 0;
    completionTokens = usage?.outputTokens ?? 0;
    totalTokens = usage?.totalTokens ?? promptTokens + completionTokens;

    const parsed = options.schema.safeParse(result.output);
    if (!parsed.success) {
      logger.error('ai_invalid_response', {
        userId: options.userId,
        role: options.role,
        modelId,
        issues: parsed.error.issues,
      });
      throw new AppError(502, 'ai_invalid_response', 'AI returned an unexpected format.');
    }
    if (totalTokens === 0 && !result.output) {
      throw new AppError(502, 'ai_empty_response', 'AI returned an empty response.');
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof AppError) throw error;
    logger.error('ai_request_failed', {
      userId: options.userId,
      role: options.role,
      modelId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new AppError(502, 'ai_unavailable', 'AI provider is unavailable.');
  } finally {
    // Retried attempts are billed at their reservation; the log must match the counter.
    const chargedTokens = totalTokens + failedAttempts * RESERVATION_TOKENS;
    await queue.settleLlmTokens(options.userId, RESERVATION_TOKENS, chargedTokens);
    await db.insert(llmUsageLog).values({
      user_id: options.userId,
      model: modelId,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: chargedTokens,
    });
  }
}
