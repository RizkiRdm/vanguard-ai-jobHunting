import type { JobImportPreview, WorkMode } from '@vanguard/contracts';
import { AppError } from '../../lib/errors.ts';
import { isAllowedDestination, type ResolveHost } from './url-policy.ts';

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const MAX_BODY_BYTES = 1024 * 1024;

export interface FetchHtmlDeps {
  fetchImpl?: typeof fetch;
  resolveHost?: ResolveHost;
  timeoutMs?: number;
  maxBytes?: number;
}

function isHtmlContentType(header: string | null): boolean {
  if (!header) return true;
  const mime = header.split(';')[0]?.trim().toLowerCase() ?? '';
  return mime === '' || mime === 'text/html' || mime === 'application/xhtml+xml';
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw AppError.badRequest('Job page response exceeds size limit');
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw AppError.badRequest('Job page response exceeds size limit');
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Fetches a public HTML page with SSRF validation on the initial URL and
 * every redirect hop, bounded response size, and bounded timeout.
 */
export async function safeFetchHtml(
  initialUrl: string,
  deps: FetchHtmlDeps = {},
): Promise<{ finalUrl: string; html: string }> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = deps.maxBytes ?? MAX_BODY_BYTES;

  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const allowed = await isAllowedDestination(currentUrl, deps.resolveHost);
    if (!allowed) {
      throw AppError.badRequest('URL destination is not allowed');
    }

    let response: Response;
    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'user-agent':
            'VanguardJobWorkspace/1.0 (+https://github.com/RizkiRdm/vanguard-ai-jobHunting)',
        },
      });
    } catch (err) {
      throw AppError.badRequest(
        `Failed to fetch URL: ${err instanceof Error ? err.message : 'network error'}`,
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw AppError.badRequest('Redirect response missing Location header');
      }
      if (hop === MAX_REDIRECTS) {
        throw AppError.badRequest('Too many redirects while fetching job URL');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw AppError.badRequest(`Job page returned HTTP ${response.status}`);
    }

    if (!isHtmlContentType(response.headers.get('content-type'))) {
      throw AppError.unsupportedMedia('URL did not return an HTML page');
    }

    const html = await readBoundedText(response, maxBytes);
    return { finalUrl: currentUrl, html };
  }

  throw AppError.badRequest('Too many redirects while fetching job URL');
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

export function stripHtmlToText(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(p|div|li|h[1-6]|br|tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function findJobPosting(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJobPosting(item);
      if (found) return found;
    }
    return null;
  }

  const record = node as Record<string, unknown>;
  const typeVal = record['@type'];
  const types = Array.isArray(typeVal) ? typeVal : [typeVal];
  if (types.some((t) => typeof t === 'string' && t.toLowerCase() === 'jobposting')) {
    return record;
  }

  if (Array.isArray(record['@graph'])) {
    return findJobPosting(record['@graph']);
  }

  return null;
}

function extractLocation(posting: Record<string, unknown>): {
  location: string | null;
  workMode: WorkMode;
} {
  const locationType = asString(posting['jobLocationType'])?.toLowerCase();
  let workMode: WorkMode = locationType === 'telecommute' ? 'remote' : 'unknown';

  const rawLoc = Array.isArray(posting['jobLocation'])
    ? posting['jobLocation'][0]
    : posting['jobLocation'];

  if (!rawLoc || typeof rawLoc !== 'object') {
    return { location: workMode === 'remote' ? 'Remote' : null, workMode };
  }

  const locObj = rawLoc as Record<string, unknown>;
  const address =
    locObj['address'] && typeof locObj['address'] === 'object'
      ? (locObj['address'] as Record<string, unknown>)
      : locObj;

  const parts = [
    asString(address['addressLocality']),
    asString(address['addressRegion']),
    asString(address['addressCountry']),
  ].filter((part): part is string => part !== null);

  const location = parts.length > 0 ? parts.join(', ') : asString(locObj['name']);
  if (workMode === 'unknown' && location) {
    const lower = location.toLowerCase();
    if (lower.includes('remote')) workMode = 'remote';
    else if (lower.includes('hybrid')) workMode = 'hybrid';
  }

  return { location, workMode };
}

function extractSalary(posting: Record<string, unknown>): string | null {
  const baseSalary = posting['baseSalary'];
  if (!baseSalary || typeof baseSalary !== 'object') return asString(baseSalary);
  const salaryObj = baseSalary as Record<string, unknown>;
  const currency = asString(salaryObj['currency']) ?? '';
  const value = salaryObj['value'];
  if (value && typeof value === 'object') {
    const valObj = value as Record<string, unknown>;
    const min = valObj['minValue'];
    const max = valObj['maxValue'];
    const unit = asString(valObj['unitText']);
    if (min !== undefined && max !== undefined) {
      return `${currency} ${min} - ${max}${unit ? ` / ${unit}` : ''}`.trim();
    }
    if (valObj['value'] !== undefined) {
      return `${currency} ${valObj['value']}${unit ? ` / ${unit}` : ''}`.trim();
    }
  }
  return asString(salaryObj['value']) ?? null;
}

function readMetaContent(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i',
  );
  const match = pattern.exec(html);
  const raw = match?.[1] ?? match?.[2];
  return raw ? decodeHtmlEntities(raw).trim() || null : null;
}

function readHtmlTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match?.[1]) return null;
  const cleaned = stripHtmlToText(match[1]);
  return cleaned || null;
}

/**
 * Extracts structured job fields from HTML using Schema.org JobPosting JSON-LD
 * first, falling back to OpenGraph/meta tags.
 */
export function extractJobFromHtml(sourceUrl: string, html: string): JobImportPreview {
  const ldRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(ldRegex)) {
    const rawJson = match[1]?.trim();
    if (!rawJson) continue;
    try {
      const parsed: unknown = JSON.parse(rawJson);
      const posting = findJobPosting(parsed);
      if (!posting) continue;

      const org =
        posting['hiringOrganization'] && typeof posting['hiringOrganization'] === 'object'
          ? (posting['hiringOrganization'] as Record<string, unknown>)
          : null;
      const { location, workMode } = extractLocation(posting);
      const rawDescription = asString(posting['description']);

      return {
        source_url: sourceUrl,
        title:
          asString(posting['title']) ?? readMetaContent(html, 'og:title') ?? readHtmlTitle(html),
        company: org ? asString(org['name']) : null,
        location,
        work_mode: workMode,
        salary_text: extractSalary(posting),
        description: rawDescription ? stripHtmlToText(rawDescription).slice(0, 20000) : null,
        raw_metadata: posting,
        extractor: 'jsonld',
      };
    } catch {
      // Ignore malformed JSON-LD blocks and continue scanning.
    }
  }

  const metaTitle = readMetaContent(html, 'og:title') ?? readHtmlTitle(html);
  const metaDesc = readMetaContent(html, 'og:description') ?? readMetaContent(html, 'description');
  const metaSite = readMetaContent(html, 'og:site_name');

  return {
    source_url: sourceUrl,
    title: metaTitle,
    company: metaSite,
    location: null,
    work_mode: 'unknown',
    salary_text: null,
    description: metaDesc ? metaDesc.slice(0, 20000) : null,
    raw_metadata: metaTitle || metaDesc || metaSite ? { metaTitle, metaDesc, metaSite } : null,
    extractor: metaTitle || metaDesc ? 'meta' : 'fallback',
  };
}

export async function importJobFromUrl(
  url: string,
  deps: FetchHtmlDeps = {},
): Promise<JobImportPreview> {
  const { finalUrl, html } = await safeFetchHtml(url, deps);
  return extractJobFromHtml(finalUrl, html);
}
