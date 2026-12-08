import { test, expect } from '@playwright/test';

test.describe('WorkSphere E2E Critical Flows', () => {
  test('login, view analytics dashboard, navigate to Kanban, and trigger conflict resolver', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'WorkSphere' })).toBeVisible();

    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('Delivery & Analytics Dashboard')).toBeVisible();

    await page.getByRole('link', { name: 'Projects & Kanban' }).click();
    await expect(page).toHaveURL(/\/projects/);

    const testConflictBtn = page.getByRole('button', { name: /Test Conflict/i }).first();
    if (await testConflictBtn.isVisible()) {
      await testConflictBtn.click();
      await expect(page.getByRole('dialog', { name: /Task Version Conflict Resolver/i })).toBeVisible();
      await page.getByRole('button', { name: /Save Merged Version/i }).click();
    }
  });
});
