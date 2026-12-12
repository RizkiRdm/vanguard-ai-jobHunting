#!/usr/bin/env node
// Checks the local toolchain and configuration. Prints names, never values.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Keep in sync with apps/server/src/config/env.ts and apps/web/src/env.ts.
// Provider API keys are NOT here: env.ts requires a key only when a configured
// model uses that provider (see aiConfigStatus below).
const REQUIRED_ENV = [
  'DATABASE_URL',
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_JWKS_URL',
  'API_BASE_URL',
];

// Mirror of PROVIDER_API_KEYS / defaults in apps/server/src/config/env.ts.
// doctor.mjs runs under plain node, so it cannot import the TS env module.
const PROVIDER_API_KEYS = {
  google: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};
const AI_DEFAULT_MODEL = 'google:gemini-2.5-flash';
const AI_ROLES = ['AI_DECISION_MODEL', 'AI_EXTRACTION_MODEL', 'AI_DECISION_FALLBACK_MODEL'];

/** Provider/model requirements for the merged env, mirroring env.ts validation. Never returns secret values. */
export function aiConfigStatus(env) {
  const errors = [];
  if (env.AI_MODEL) {
    errors.push({
      name: 'AI_MODEL',
      message: 'AI_MODEL has been removed; use AI_DECISION_MODEL and AI_EXTRACTION_MODEL instead',
    });
  }
  const roles = [];
  const required = new Map();
  for (const name of AI_ROLES) {
    const raw = env[name];
    const isFallback = name === 'AI_DECISION_FALLBACK_MODEL';
    const value = raw !== undefined ? raw : isFallback ? undefined : AI_DEFAULT_MODEL;
    if (value === undefined) continue;
    const match = /^(google|openai|anthropic):(.+)$/.exec(value);
    if (!match) {
      errors.push({
        name,
        message: `${name} must be provider:model (google, openai, or anthropic)`,
      });
      continue;
    }
    const provider = match[1];
    roles.push({ name, modelId: value, provider, source: raw !== undefined ? 'env' : 'default' });
    const key = PROVIDER_API_KEYS[provider];
    if (!required.has(key)) required.set(key, []);
    required.get(key).push(name);
  }
  return { roles, requiredKeys: [...required].map(([key, roles]) => ({ key, roles })), errors };
}

export function parseEnvFile(text) {
  const out = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line
      .slice(0, eq)
      .replace(/^export\s+/, '')
      .trim();
    let value = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

export function envStatus(required, env) {
  return required.map((name) => {
    const value = env[name] ?? '';
    if (value === '') return { name, status: 'missing' };
    if (/^(replace|changeme|your[-_])/i.test(value)) return { name, status: 'placeholder' };
    return { name, status: 'present' };
  });
}

export function minNodeVersion(enginesNode) {
  const match = /(\d+)/.exec(enginesNode ?? '');
  return match ? Number(match[1]) : 0;
}

export function isAtLeast(current, minimum) {
  const major = Number.parseInt(String(current).split('.')[0], 10);
  return Number.isFinite(major) && major >= minimum;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function dependenciesHealthy() {
  try {
    execFileSync('bun', ['pm', 'ls'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return true;
  } catch {
    return false;
  }
}

function playwrightBrowsers() {
  const dirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(homedir(), '.cache', 'ms-playwright'),
    join(homedir(), 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    return readdirSync(dir).filter((entry) => entry.startsWith('chromium'));
  }
  return [];
}

export function requiredChromiumDirs(browsersJson) {
  const revs = {};
  for (const b of browsersJson?.browsers ?? []) revs[b.name] = b.revision;
  const dirs = [];
  if (revs['chromium-headless-shell'])
    dirs.push(`chromium_headless_shell-${revs['chromium-headless-shell']}`);
  if (revs['chromium']) dirs.push(`chromium-${revs['chromium']}`);
  return dirs;
}

export function missingRequiredDirs(required, installed) {
  return required.filter((dir) => !installed.includes(dir));
}

function playwrightCoreDir(pwDir) {
  const candidates = [
    join(dirname(pwDir), 'playwright-core'),
    join(pwDir, 'node_modules', 'playwright-core'),
  ];
  return candidates.find((d) => existsSync(join(d, 'browsers.json')));
}

function main() {
  const labels = { ok: 'ok  ', warn: 'warn', fail: 'fail' };
  const lines = [];
  let errors = 0;
  let warnings = 0;

  function report(level, message) {
    if (level === 'fail') errors += 1;
    if (level === 'warn') warnings += 1;
    lines.push(`${labels[level]}  ${message}`);
  }

  const pkg = readJson(join(root, 'package.json'));

  const minNode = minNodeVersion(pkg.engines?.node);
  if (isAtLeast(process.versions.node, minNode)) {
    report('ok', `node ${process.versions.node} (package.json requires ${pkg.engines?.node})`);
  } else {
    report('fail', `node ${process.versions.node} is below the required ${pkg.engines?.node}`);
  }

  if (existsSync(join(root, 'bun.lock'))) {
    report('ok', 'bun.lock present');
  } else {
    report('fail', 'bun.lock missing - run bun install');
  }

  if (existsSync(join(root, 'node_modules'))) {
    report('ok', 'node_modules present');
  } else {
    report('fail', 'node_modules missing - run bun install');
  }

  if (!dependenciesHealthy()) {
    report('warn', 'bun pm ls failed - run bun install');
  }

  const envPath = join(root, '.env');
  const fileEnv = existsSync(envPath) ? parseEnvFile(readFileSync(envPath, 'utf8')) : {};
  const merged = { ...fileEnv, ...process.env };
  if (!existsSync(envPath)) report('warn', '.env not found (copy .env.example and fill it in)');

  for (const { name, status } of envStatus(REQUIRED_ENV, merged)) {
    if (status === 'present') report('ok', `${name} present`);
    else if (status === 'placeholder') report('fail', `${name} still has an example value`);
    else report('fail', `${name} missing`);
  }

  const ai = aiConfigStatus(merged);
  for (const { message } of ai.errors) report('fail', message);
  for (const role of ai.roles) {
    report(
      'ok',
      `${role.name}=${role.modelId}${role.source === 'default' ? ' (default)' : ''} [${role.provider}]`,
    );
  }
  const requiredKeyNames = new Set(ai.requiredKeys.map(({ key }) => key));
  for (const { key, roles } of ai.requiredKeys) {
    const [{ status }] = envStatus([key], merged);
    if (status === 'present') report('ok', `${key} present (required by ${roles.join(', ')})`);
    else if (status === 'placeholder')
      report('fail', `${key} still has an example value (required by ${roles.join(', ')})`);
    else report('fail', `${key} missing (required by ${roles.join(', ')})`);
  }
  for (const [provider, key] of Object.entries(PROVIDER_API_KEYS)) {
    if (requiredKeyNames.has(key)) continue;
    const [{ status }] = envStatus([key], merged);
    if (status === 'present')
      report('ok', `${key} present (optional - no configured model uses ${provider})`);
  }

  if (existsSync(join(root, '.env.example'))) {
    const example = parseEnvFile(readFileSync(join(root, '.env.example'), 'utf8'));
    const undocumented = Object.keys(fileEnv).filter((key) => !(key in example));
    if (undocumented.length > 0) {
      report('warn', `.env keys not in .env.example: ${undocumented.join(', ')}`);
    }
  }

  if (!merged.TEST_DATABASE_URL) {
    report('warn', 'TEST_DATABASE_URL unset - the 4 database integration tests will skip');
  }

  const pwDir = [
    join(root, 'apps', 'server', 'node_modules', 'playwright'),
    join(root, 'node_modules', 'playwright'),
  ].find((d) => existsSync(join(d, 'package.json')));
  if (!pwDir) {
    report('fail', 'playwright not installed - run bun install');
  } else {
    const pwVersion = readJson(join(pwDir, 'package.json')).version;
    const coreDir = playwrightCoreDir(pwDir);
    if (!coreDir) {
      report(
        'warn',
        `playwright ${pwVersion} installed but playwright-core/browsers.json not found - cannot verify browser revision`,
      );
    } else {
      const required = requiredChromiumDirs(readJson(join(coreDir, 'browsers.json')));
      const installed = playwrightBrowsers();
      const missing = missingRequiredDirs(required, installed);
      if (missing.length === 0) {
        report('ok', `playwright ${pwVersion} browsers present: ${installed.join(', ')}`);
      } else {
        report(
          'fail',
          `playwright ${pwVersion} requires ${missing.join(', ')} (installed: ${installed.join(', ') || 'none'}) - run node_modules/.bin/playwright install chromium`,
        );
      }
    }
  }

  const migrationsDir = join(root, 'supabase', 'migrations');
  if (existsSync(migrationsDir)) {
    const count = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).length;
    report('ok', `${count} migrations in supabase/migrations (apply with bun run db:migrate)`);
  }

  console.log(lines.join('\n'));
  console.log(`\n${errors} error(s), ${warnings} warning(s)`);
  process.exit(errors > 0 ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
