import { test, expect } from '@playwright/test';

test('unauthenticated dashboard visit redirects to login', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login\?redirectTo=/);
  await expect(page.getByLabel(/email/i)).toBeVisible();
});

test('unauthenticated task detail visit redirects to login', async ({ page }) => {
  await page.goto('/tasks/00000000-0000-0000-0000-000000000000');
  await expect(page).toHaveURL(/\/login\?redirectTo=/);
});
