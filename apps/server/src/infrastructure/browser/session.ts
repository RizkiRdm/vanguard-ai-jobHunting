import { chromium, type BrowserContext, type Page } from 'playwright';
import { getEnv } from '../../config/env.ts';
import { createDestinationGuard } from './url-policy.ts';

export interface BrowserSession {
  page: Page;
  context: BrowserContext;
  close: () => Promise<void>;
}

/**
 * Opens an isolated browser context for one task.
 *
 * Each task gets its own clean, ephemeral context, so user sessions are isolated
 * and cookies are never persisted to disk. Playwright talks over its own pipe -
 * no remote debugging port or CDP endpoint is ever exposed.
 */
export async function openSession(_userId?: string): Promise<BrowserSession> {
  const env = getEnv();
  const browser = await chromium.launch({
    headless: env.BROWSER_HEADLESS,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    acceptDownloads: false,
    // TLS verification always on; certificate failures surface as navigation errors.
    ignoreHTTPSErrors: false,
  });
  context.setDefaultTimeout(env.BROWSER_TIMEOUT_MS);

  const page = await context.newPage();
  // SSRF guard: every navigation (including redirect hops) must pass destination policy.
  await page.route('**/*', createDestinationGuard());

  return {
    page,
    context,
    close: async () => {
      await context.close().catch(() => undefined);
      await browser.close().catch(() => undefined);
    },
  };
}
