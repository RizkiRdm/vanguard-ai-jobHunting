import type { Page } from 'playwright';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '../../lib/logger.ts';
import { SEARCH_ENDPOINTS, searchJobs, unwrapRedirect } from './discovery.ts';

vi.mock('../../lib/logger.ts', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

const warn = vi.mocked(logger.warn);

describe('discovery', () => {
  beforeEach(() => warn.mockClear());

  describe('unwrapRedirect', () => {
    it('decodes uddg parameter correctly', () => {
      const target = 'https://example.com/jobs/123';
      const encoded = encodeURIComponent(target);
      const href = `/l/?uddg=${encoded}&routine=1`;
      expect(unwrapRedirect(href, 'https://duckduckgo.com/html/')).toBe(target);
    });

    it('decodes uddg exactly once, preserving percent-encoded characters', () => {
      const target = 'https://example.com/jobs/a%20b?x=%26y';
      const href = `/l/?uddg=${encodeURIComponent(target)}&routine=1`;
      expect(unwrapRedirect(href, 'https://duckduckgo.com/html/')).toBe(target);
    });

    it('returns raw href if uddg is absent', () => {
      const href = 'https://example.com/direct';
      expect(unwrapRedirect(href)).toBe(href);
    });

    it('rejects malformed urls', () => {
      expect(unwrapRedirect(':::not-a-url:::')).toBeNull();
    });

    it('rejects malformed uddg targets', () => {
      expect(unwrapRedirect('/l/?uddg=https%3A%2F%2F%zz')).toBeNull();
    });

    it.each(['javascript:alert(1)', 'file:///etc/passwd', 'httpxyz://evil.example/x'])(
      'rejects unsupported scheme %s',
      (target) => {
        expect(unwrapRedirect(`/l/?uddg=${encodeURIComponent(target)}`)).toBeNull();
        expect(unwrapRedirect(target)).toBeNull();
      },
    );

    it.each([
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1/jobs/1',
      'http://localhost:3000/jobs/1',
    ])('rejects prohibited destination %s', (target) => {
      expect(unwrapRedirect(`/l/?uddg=${encodeURIComponent(target)}`)).toBeNull();
      expect(unwrapRedirect(target)).toBeNull();
    });
  });

  describe('searchJobs', () => {
    it('navigates to canonical endpoint first and parses jobs', async () => {
      const visitedUrls: string[] = [];
      const mockPage = {
        goto: vi.fn(async (url: string) => {
          visitedUrls.push(url);
          return null;
        }),
        $$eval: vi.fn(async (selector: string) => {
          if (selector === 'a.result__a') {
            return [
              { title: 'Software Engineer', href: '/l/?uddg=https%3A%2F%2Fjob.com%2F1' },
              { title: 'Frontend Developer', href: '/l/?uddg=https%3A%2F%2Fjob.com%2F2' },
            ];
          }
          if (selector === '.result__snippet') {
            return ['Build great things', 'Write clean code'];
          }
          return [];
        }),
      } as unknown as Page;

      const jobs = await searchJobs(mockPage, 'engineer remote', 1);

      expect(visitedUrls[0]).toBe('https://duckduckgo.com/html/?q=engineer+remote');
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toEqual({
        title: 'Software Engineer',
        company: null,
        location: null,
        url: 'https://job.com/1',
        snippet: 'Build great things',
      });
    });

    it('retries fallback endpoint when primary navigation encounters cert error', async () => {
      const visitedUrls: string[] = [];
      const mockPage = {
        goto: vi.fn(async (url: string) => {
          visitedUrls.push(url);
          if (url.startsWith(SEARCH_ENDPOINTS[0])) {
            throw new Error('net::ERR_CERT_COMMON_NAME_INVALID at https://duckduckgo.com/html/');
          }
          return null;
        }),
        $$eval: vi.fn(async (selector: string) => {
          if (selector === 'a.result__a') {
            return [{ title: 'Fallback Job', href: 'https://fallback.com/job' }];
          }
          if (selector === '.result__snippet') {
            return ['Snippet from fallback'];
          }
          return [];
        }),
      } as unknown as Page;

      const jobs = await searchJobs(mockPage, 'devops', 10);

      expect(visitedUrls).toHaveLength(2);
      expect(visitedUrls[0]).toContain(SEARCH_ENDPOINTS[0]);
      expect(visitedUrls[1]).toContain(SEARCH_ENDPOINTS[1]);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.title).toBe('Fallback Job');
      expect(warn).toHaveBeenCalledWith(
        'discovery_cert_error',
        expect.objectContaining({ endpoint: SEARCH_ENDPOINTS[0] }),
      );
    });

    it('skips unsuitable destinations and keeps valid jobs', async () => {
      const mockPage = {
        goto: vi.fn(async () => null),
        $$eval: vi.fn(async (selector: string) => {
          if (selector === 'a.result__a') {
            return [
              { title: 'Good', href: '/l/?uddg=https%3A%2F%2Fgood.example%2Fjob' },
              { title: 'BadScheme', href: 'httpxyz://evil.example/x' },
              { title: 'JS', href: '/l/?uddg=javascript%3Aalert(1)' },
            ];
          }
          if (selector === '.result__snippet') return ['a', 'b', 'c'];
          return [];
        }),
      } as unknown as Page;

      const jobs = await searchJobs(mockPage, 'q', 10);

      expect(jobs.map((job) => job.title)).toEqual(['Good']);
    });

    it('throws error if all endpoints fail to navigate', async () => {
      const mockPage = {
        goto: vi.fn(async () => {
          throw new Error('net::ERR_CONNECTION_REFUSED');
        }),
      } as unknown as Page;

      await expect(searchJobs(mockPage, 'fail', 5)).rejects.toThrow('net::ERR_CONNECTION_REFUSED');
    });

    it('retries the same endpoint once on transient 429 then succeeds', async () => {
      const visitedUrls: string[] = [];
      let attempts = 0;
      const mockPage = {
        goto: vi.fn(async (url: string) => {
          visitedUrls.push(url);
          attempts += 1;
          return attempts === 1 ? { status: () => 429 } : null;
        }),
        $$eval: vi.fn(async (selector: string) => {
          if (selector === 'a.result__a') {
            return [{ title: 'Recovered Job', href: 'https://jobs.com/1' }];
          }
          if (selector === '.result__snippet') {
            return ['after retry'];
          }
          return [];
        }),
      } as unknown as Page;

      const jobs = await searchJobs(mockPage, 'retry', 10, [SEARCH_ENDPOINTS[0]], 0);

      expect(visitedUrls).toHaveLength(2);
      expect(visitedUrls[0]).toBe(visitedUrls[1]);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.title).toBe('Recovered Job');
    });

    it('falls back to the second selector when the primary returns no rows', async () => {
      const mockPage = {
        goto: vi.fn(async () => null),
        $$eval: vi.fn(async (selector: string) => {
          if (selector === 'a.result__a') return [];
          if (selector === '.result a[href]') {
            return [{ title: 'Fallback Selector Job', href: 'https://jobs.com/2' }];
          }
          if (selector === '.result__snippet') return ['snippet'];
          return [];
        }),
      } as unknown as Page;

      const jobs = await searchJobs(mockPage, 'fallback', 10);

      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.title).toBe('Fallback Selector Job');
    });

    it('returns an empty array only when the page shows a no-results state', async () => {
      const mockPage = {
        goto: vi.fn(async () => null),
        $$eval: vi.fn(async () => []),
        evaluate: vi.fn(async () => 'No results.'),
      } as unknown as Page;

      await expect(searchJobs(mockPage, 'nothing', 10)).resolves.toEqual([]);
    });

    it('throws instead of reporting zero when the page is blocked or changed', async () => {
      const mockPage = {
        goto: vi.fn(async () => null),
        $$eval: vi.fn(async () => []),
        evaluate: vi.fn(async () => 'Please solve the captcha to continue'),
      } as unknown as Page;

      await expect(searchJobs(mockPage, 'nothing', 10)).rejects.toThrow(/blocked|structure/);
    });
  });
});
