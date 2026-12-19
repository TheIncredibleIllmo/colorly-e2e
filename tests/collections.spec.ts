import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { listUrl, type SeededPaint } from './support/api';

const row = (page: Page, paint: SeededPaint) => page.getByTestId('paint-row').filter({ hasText: paint.name });

/** Clicks a toggle and waits until the API has saved it, so leaving the page cannot cancel the call. */
async function toggle(page: Page, paint: SeededPaint, testId: 'favorite-toggle' | 'existence-toggle') {
  const saved = page.waitForResponse((response) => /\/users\/me\/(favorite-paints|inventory)\//.test(response.url()) && response.request().method() !== 'OPTIONS' && response.ok());
  await row(page, paint).getByTestId(testId).click();
  await saved;
}

// The heart and the box on a paint, and the Favorites and Existences screens they feed.
test.describe('favorites and Existences', () => {
  test('a visitor does not see the toggles', async ({ page, paints }) => {
    await page.goto(listUrl(paints[0]));
    await expect(page.getByTestId('paint-row')).toHaveCount(3);
    await expect(page.getByTestId('favorite-toggle')).toHaveCount(0);
    await expect(page.getByTestId('existence-toggle')).toHaveCount(0);
  });

  test('hearting a paint puts it in Favorites, and the heart removes it again', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await toggle(page, paints[0], 'favorite-toggle');
    await expect(row(page, paints[0]).getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, paints[1]).getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'false');

    await page.goto('/en/favorites');
    await expect(page.getByTestId('paint-row')).toHaveCount(1);
    await expect(row(page, paints[0])).toBeVisible();

    await toggle(page, paints[0], 'favorite-toggle');
    await expect(page.getByTestId('collection-empty')).toBeVisible();
  });

  test('Existences show how many pots of each paint as text, and the paint dialog edits it: 1 Shiny Skin, 2 Off-White, 1 Khaki', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    for (const paint of paints) {
      await toggle(page, paint, 'existence-toggle');
      await expect(row(page, paint).getByTestId('existence-toggle')).toHaveAttribute('aria-pressed', 'true');
    }

    await page.goto('/en/existences');
    await expect(row(page, paints[0]).getByTestId('pot-count')).toHaveText('1 pot');
    await expect(row(page, paints[0]).getByRole('button', { name: 'One more pot' })).toHaveCount(0); // the list only shows the count

    // The count is edited in the paint's dialog.
    await row(page, paints[1]).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('quantity-value')).toHaveText('1');
    const saved = page.waitForResponse((response) => response.url().includes('quantity=2') && response.ok());
    await dialog.getByRole('button', { name: 'One more pot' }).click();
    await saved;
    await expect(dialog.getByTestId('quantity-value')).toHaveText('2');
    await expect(dialog.getByRole('button', { name: 'One less pot' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(row(page, paints[1]).getByTestId('pot-count')).toHaveText('2 pots');

    await page.reload(); // the counts were saved, not just shown
    await expect(row(page, paints[0]).getByTestId('pot-count')).toHaveText('1 pot');
    await expect(row(page, paints[1]).getByTestId('pot-count')).toHaveText('2 pots');
    await expect(row(page, paints[2]).getByTestId('pot-count')).toHaveText('1 pot');
  });
});
