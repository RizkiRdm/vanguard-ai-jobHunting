import { test, expect } from '@playwright/test';

test('landing page renders the hero and a login entry point', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Organize your job search');
  await expect(page.getByRole('link', { name: /log in|sign in/i }).first()).toBeVisible();
});
