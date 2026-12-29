import { test, expect } from '@playwright/test';
import { API_URL } from '../playwright.config';

test('api health endpoint reports operational', async ({ request }) => {
  const response = await request.get(`${API_URL}/health`);
  expect(response.ok()).toBe(true);
  await expect(response.json()).resolves.toMatchObject({
    status: 'operational',
    service: 'vanguard-api',
  });
});
