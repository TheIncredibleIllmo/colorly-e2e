import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

test.describe('onboarding tour', () => {
  test('a first visit shows the five steps, and finishing them stops it coming back', async ({ page, signInAs }) => {
    await signInAs({ showTour: true });
    await page.goto('/en/explore');
    await expect(byId(page, 'tour-card')).toBeVisible({ timeout: 15_000 });
    await expect(byId(page, 'tour-card')).toContainText('Find any paint');

    for (let step = 0; step < 4; step++) await byId(page, 'tour-next').click();
    await expect(byId(page, 'tour-card')).toContainText('Keep your favorite paints');
    await byId(page, 'tour-next').click(); // Done
    await expect(byId(page, 'tour-card')).toHaveCount(0);

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500); // longer than the tour's start delay: it must stay away
    await expect(byId(page, 'tour-card')).toHaveCount(0);
  });

  test('skipping counts as seen, and Replay tour opens it again', async ({ page, signInAs }) => {
    await signInAs({ showTour: true });
    await page.goto('/en/explore');
    await byId(page, 'tour-skip').click({ timeout: 15_000 });
    await expect(byId(page, 'tour-card')).toHaveCount(0);

    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    await expect(byId(page, 'tour-card')).toHaveCount(0);

    await page.getByTestId('account-menu').click();
    await page.getByTestId('replay-tour').click();
    await expect(byId(page, 'tour-card')).toBeVisible();
  });

  test('a visitor who has not signed in gets no tour', async ({ page }) => {
    await page.goto('/en/explore');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    await expect(byId(page, 'tour-card')).toHaveCount(0);
  });
});
