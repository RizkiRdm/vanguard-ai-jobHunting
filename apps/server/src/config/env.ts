import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Repo root, independent of the working directory: `bun --filter` runs
// workspace scripts with cwd = apps/server, where a root .env is invisible.
export const REPO_ROOT_ENV = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../.env');

export const PROVIDER_API_KEYS = {
  google: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
} as const;

export type AiProvider = keyof typeof PROVIDER_API_KEYS;

const AI_MODEL_ROLES = ['AI_DECISION_MODEL', 'AI_EXTRACTION_MODEL'] as const;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    // PostgreSQL (Supabase) - direct connection for the task queue and app data.
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

    // Supabase Auth + Storage
    SUPABASE_URL: z.string().url('SUPABASE_URL must be a URL'),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1, 'SUPABASE_PUBLISHABLE_KEY is required'),
    SUPABASE_SECRET_KEY: z.string().min(1, 'SUPABASE_SECRET_KEY is required'),
    // Public JWKS used to verify access tokens locally instead of calling Auth per request.
    SUPABASE_JWKS_URL: z.string().url('SUPABASE_JWKS_URL must be a URL'),

    // AI providers: a key is required only when a configured model uses it.
    GEMINI_API_KEY: z.string().min(1).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    AI_DECISION_MODEL: z.string().min(1).default('google:gemini-2.5-flash'),
    AI_EXTRACTION_MODEL: z.string().min(1).default('google:gemini-2.5-flash'),
    // Opt-in decision fallback (issue #108): unset means no substitution, ever.
    AI_DECISION_FALLBACK_MODEL: z.string().min(1).optional(),
    DAILY_TOKEN_BUDGET: z.coerce.number().int().positive().default(1_000_000),

    // HTTP
    API_PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    API_BASE_URL: z.string().default('http://localhost:8000'),
    WEB_ORIGIN: z.string().default('http://localhost:5173'),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),
    RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),

    // Worker
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
    WORKER_POLL_MS: z.coerce.number().int().min(100).default(2000),
    TASK_LEASE_SECONDS: z.coerce.number().int().min(30).default(180),
    // Failed executions allowed before a task is marked failed; human-input
    // pauses/resumes do not consume attempts (see 20260101000006 migration).
    TASK_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),

    // Browser
    BROWSER_HEADLESS: z
      .string()
      .default('true')
      .transform((v) => v !== 'false'),
    BROWSER_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
  })
  .superRefine((env, ctx) => {
    const validateModel = (value: string, role: string) => {
      // A bare provider (`google:`) must fail: the model id after the prefix is required.
      if (!/^(google|openai|anthropic):.+$/.test(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [role],
          message: `${role} must be provider:model (google, openai, or anthropic)`,
        });
        return;
      }
      const provider = value.split(':')[0] as AiProvider;
      const key = PROVIDER_API_KEYS[provider];
      if (!env[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when ${role} uses ${provider}`,
        });
      }
    };
    for (const role of AI_MODEL_ROLES) validateModel(env[role], role);
    if (env.AI_DECISION_FALLBACK_MODEL) {
      validateModel(env.AI_DECISION_FALLBACK_MODEL, 'AI_DECISION_FALLBACK_MODEL');
    }
  });

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/** Validates process.env. Throws on missing or malformed values so startup fails fast. */
export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // AI_MODEL was removed; Zod would otherwise strip it silently. Fail loudly instead.
  if (source.AI_MODEL) {
    throw new Error(
      'AI_MODEL has been removed; use AI_DECISION_MODEL and AI_EXTRACTION_MODEL instead.',
    );
  }
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${detail}`);
  }
  return parsed.data;
}

export function getEnv(): Env {
  for (const path of [resolve(process.cwd(), '.env'), REPO_ROOT_ENV]) {
    try {
      process.loadEnvFile(path);
    } catch {
      // No .env file at this path: rely on the real environment.
    }
  }
  cached ??= parseEnv();
  return cached;
}

/** Test helper: override the memoized environment. */
export function setEnv(env: Env): void {
  cached = env;
}
