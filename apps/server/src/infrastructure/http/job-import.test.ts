import { describe, expect, it } from 'vitest';
import { extractJobFromHtml, safeFetchHtml, stripHtmlToText } from './job-import.ts';
import type { ResolveHost } from './url-policy.ts';

const publicDns: ResolveHost = async () => ['93.184.216.34'];
const privateDns: ResolveHost = async () => ['127.0.0.1'];

describe('stripHtmlToText', () => {
  it('removes scripts, styles, and tags while preserving paragraph breaks', () => {
    const html =
      '<style>.x{}</style><script>alert(1)</script><p>Hello <b>world</b></p><p>Second</p>';
    expect(stripHtmlToText(html)).toBe('Hello world\nSecond');
  });
});

describe('extractJobFromHtml', () => {
  it('extracts Schema.org JobPosting JSON-LD fields', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org/",
              "@type": "JobPosting",
              "title": "Backend Engineer",
              "hiringOrganization": { "@type": "Organization", "name": "Acme Corp" },
              "jobLocationType": "TELECOMMUTE",
              "baseSalary": {
                "currency": "USD",
                "value": { "minValue": 120000, "maxValue": 150000, "unitText": "YEAR" }
              },
              "description": "<p>Build Go and PostgreSQL services.</p>"
            }
          </script>
        </head>
        <body></body>
      </html>
    `;
    const preview = extractJobFromHtml('https://example.com/jobs/1', html);
    expect(preview.extractor).toBe('jsonld');
    expect(preview.title).toBe('Backend Engineer');
    expect(preview.company).toBe('Acme Corp');
    expect(preview.work_mode).toBe('remote');
    expect(preview.salary_text).toBe('USD 120000 - 150000 / YEAR');
    expect(preview.description).toBe('Build Go and PostgreSQL services.');
  });

  it('falls back to OpenGraph and title tags when JobPosting JSON-LD is absent', () => {
    const html = `
      <html>
        <head>
          <title>Frontend Engineer - Example</title>
          <meta property="og:title" content="Frontend Engineer" />
          <meta property="og:site_name" content="Example Inc" />
          <meta name="description" content="Work with SvelteKit and TypeScript." />
        </head>
      </html>
    `;
    const preview = extractJobFromHtml('https://example.com/jobs/2', html);
    expect(preview.extractor).toBe('meta');
    expect(preview.title).toBe('Frontend Engineer');
    expect(preview.company).toBe('Example Inc');
    expect(preview.description).toBe('Work with SvelteKit and TypeScript.');
  });
});

describe('safeFetchHtml', () => {
  it('blocks private IP literals and private DNS resolutions before fetching', async () => {
    let called = false;
    const fetchImpl: typeof fetch = async () => {
      called = true;
      return new Response('ok');
    };

    await expect(
      safeFetchHtml('http://127.0.0.1/admin', { fetchImpl, resolveHost: publicDns }),
    ).rejects.toThrow(/not allowed/i);
    await expect(
      safeFetchHtml('https://internal.example.com/', { fetchImpl, resolveHost: privateDns }),
    ).rejects.toThrow(/not allowed/i);
    expect(called).toBe(false);
  });

  it('blocks redirects to private destinations', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      });

    await expect(
      safeFetchHtml('https://example.com/job', { fetchImpl, resolveHost: publicDns }),
    ).rejects.toThrow(/not allowed/i);
  });

  it('rejects oversized responses', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response('x'.repeat(200), {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });

    await expect(
      safeFetchHtml('https://example.com/job', { fetchImpl, resolveHost: publicDns, maxBytes: 50 }),
    ).rejects.toThrow(/size limit/i);
  });
});
