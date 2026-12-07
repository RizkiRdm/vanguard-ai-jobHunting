import type { Page } from '@playwright/test';

/** Navigate and wait until Svelte has hydrated, so event handlers are attached. */
export async function gotoHydrated(page: Page, path: string) {
  await page.goto(path);
  await page.locator('html[data-hydrated="true"]').waitFor({ state: 'attached' });
}
