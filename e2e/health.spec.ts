import { test, expect } from '@playwright/test';

test('api health endpoint reports operational', async ({ request }) => {
  const response = await request.get('http://localhost:8000/health');
  expect(response.ok()).toBe(true);
  await expect(response.json()).resolves.toMatchObject({
    status: 'operational',
    service: 'vanguard-api',
  });
});
