import { test, expect } from '@playwright/test';
import { gotoHydrated } from './nav';

test('login form exposes reset and reports an invalid email inline', async ({ page }) => {
  await gotoHydrated(page, '/login');

  const email = page.getByLabel(/email/i);
  await expect(email).toBeVisible();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page.getByRole('button', { name: /forgot password/i })).toBeVisible();

  await email.fill('not-an-email');
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();

  const error = page.locator('#email-error');
  await expect(error).toHaveText(/valid email/i);
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(email).toHaveAttribute('aria-describedby', 'email-error');
});

test('forgot password is keyboard reachable and confirms neutrally', async ({ page }) => {
  await page.route('**/auth/v1/recover*', (route) => route.fulfill({ status: 200, body: '{}' }));
  await gotoHydrated(page, '/login');
  await page.getByLabel(/email/i).fill('nobody@example.com');

  const reset = page.getByRole('button', { name: /forgot password/i });
  await reset.focus();
  await expect(reset).toBeFocused();
  await reset.click();

  await expect(page.getByText(/a reset link is on its way/i)).toBeVisible();
});
