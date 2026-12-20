import type { Page } from 'playwright';
import { logger } from '../../lib/logger.ts';
import { passesLiteralPolicy } from './url-policy.ts';

export interface JobCandidate {
  title: string;
  company: string | null;
  location: string | null;
  url: string;
  snippet: string | null;
}

const DEFAULT_SEARCH_ENDPOINT = 'https://duckduckgo.com/html/';

/** Total navigation attempts per endpoint before falling back to the next one. */
const NAVIGATION_ATTEMPTS = 2;
/** Default backoff between navigation retries; tests inject 0. */
const DEFAULT_RETRY_DELAY_MS = 50;

/**
 * DuckDuckGo result selectors, most specific first. Markup changes are handled by
 * trying the next strategy when a selector yields zero rows.
 */
const RESULT_SELECTORS = ['a.result__a', '.result a[href]'] as const;

interface RawResult {
  title: string;
  href: string;
}

/**
 * Search engines used for discovery. Canonical duckduckgo.com/html/ is preferred;
 * fall back to the secondary endpoint if primary navigation fails. TLS certificate
 * failures are not suppressed — they surface as navigation errors and trigger the
 * fallback instead of disabling verification.
 */
export const SEARCH_ENDPOINTS = [
  DEFAULT_SEARCH_ENDPOINT,
  'https://html.duckduckgo.com/html/',
] as const;

/**
 * Resolves a result href to its job destination, or null when the destination is
 * malformed, not http(s), or a prohibited literal destination (SSRF policy;
 * hostname DNS is checked again at navigation time). `searchParams.get`
 * already percent-decodes the uddg target exactly once — decoding again would
 * corrupt targets whose URLs contain literal %XX sequences, so the parsed
 * value is used as-is.
 */
export function unwrapRedirect(
  href: string,
  baseUrl: string = DEFAULT_SEARCH_ENDPOINT,
): string | null {
  try {
    const target = new URL(href, baseUrl).searchParams.get('uddg');
    const parsed = new URL(target ?? href);
    return passesLiteralPolicy(parsed.href) ? parsed.href : null;
  } catch {
    return null;
  }
}

/** 429 and 5xx are treated as transient and retried on the same endpoint. */
function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function delay(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export async function searchJobs(
  page: Page,
  query: string,
  limit: number,
  endpoints: readonly string[] = SEARCH_ENDPOINTS,
  retryDelayMs: number = DEFAULT_RETRY_DELAY_MS,
): Promise<JobCandidate[]> {
  let lastError: Error | null = null;
  let activeEndpoint: string | null = null;

  for (const endpoint of endpoints) {
    const searchUrl = new URL(endpoint);
    searchUrl.searchParams.set('q', query);

    for (let attempt = 1; attempt <= NAVIGATION_ATTEMPTS; attempt++) {
      try {
        const response = await page.goto(searchUrl.toString(), { waitUntil: 'domcontentloaded' });
        const status = response?.status();
        if (status !== undefined && isTransientStatus(status)) {
          lastError = new Error(`HTTP ${status} from ${endpoint}`);
          if (attempt < NAVIGATION_ATTEMPTS) {
            logger.warn('discovery_navigation_retry', { endpoint, status, attempt });
            await delay(retryDelayMs);
            continue;
          }
          logger.warn('discovery_navigation_failed', { endpoint, error: lastError.message });
          break;
        }
        activeEndpoint = endpoint;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        const event = /ERR_CERT/.test(lastError.message)
          ? 'discovery_cert_error'
          : 'discovery_navigation_failed';
        logger.warn(event, { endpoint, error: lastError.message });
        break;
      }
    }

    if (activeEndpoint) break;
  }

  if (!activeEndpoint) {
    throw lastError ?? new Error('Discovery navigation failed across all endpoints');
  }

  logger.info('discovery_endpoint_selected', { endpoint: activeEndpoint });

  let raw: RawResult[] = [];
  for (const selector of RESULT_SELECTORS) {
    const found = await page.$$eval(selector, (elements): RawResult[] =>
      elements.map((el) => ({
        title: (el.textContent ?? '').trim(),
        href: (el as HTMLAnchorElement).href,
      })),
    );
    if (found.length > 0) {
      raw = found;
      logger.info('discovery_selector_matched', { selector });
      break;
    }
  }

  if (raw.length === 0) {
    // Zero extracted rows is ambiguous: a genuine no-results page must say so.
    // Anything else (captcha/consent/markup drift) is a failed search, not success.
    let text = '';
    if (typeof page.evaluate === 'function') {
      try {
        text = await page.evaluate(() => document.body?.innerText ?? '');
      } catch {
        text = '';
      }
    }
    const blocked = /captcha|blocked|access denied|are you (a )?human|unusual traffic/i.test(text);
    if (!blocked && /no results/i.test(text)) return [];
    throw new Error('Discovery blocked or page structure changed: no results found in page');
  }

  const snippets = await page.$$eval('.result__snippet', (elements) =>
    elements.map((el) => (el.textContent ?? '').trim()),
  );

  const jobs: JobCandidate[] = [];
  for (const [index, entry] of raw.entries()) {
    if (!entry.title || !entry.href) continue;
    const url = unwrapRedirect(entry.href, activeEndpoint);
    if (!url) continue;
    jobs.push({
      title: entry.title,
      company: null,
      location: null,
      url,
      snippet: snippets[index] ?? null,
    });
    if (jobs.length >= limit) break;
  }
  return jobs;
}
