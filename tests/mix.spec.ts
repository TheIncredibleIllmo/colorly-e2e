import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { listUrl } from './support/api';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

/** Searches the mix picker for a paint and picks the matching option. */
async function pickPaint(page: Page, paint: { name: string }) {
  await byId(page, 'picker-search').fill(paint.name);
  await byId(page, 'picker-option').filter({ hasText: paint.name }).first().click();
}

test.describe('Mix paints', () => {
  test('combines two paints, updates when parts change, and marks Mix active in the switch', async ({ page, signInAs, paints, isMobile }) => {
    await signInAs();
    await page.goto('/en/recipes/mix');

    // The segmented switch marks Mix as current while keeping the Recipes nav item active.
    const recipesTab = byId(page, isMobile ? 'nav-recipes-tab' : 'nav-recipes');
    await expect(byId(page, 'mix-view')).toBeVisible();
    await expect(byId(page, 'switch-mix')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-recipes')).not.toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-projects')).not.toHaveAttribute('aria-current', 'page');
    await expect(recipesTab).toHaveAttribute('aria-current', 'page');

    await expect(byId(page, 'mix-combine-panel')).toBeVisible();
    await expect(byId(page, 'mix-need-more')).toBeVisible();

    // Pick two contrasting paints (#E0B49A and #8A7F4B) so changing parts shifts the mixed color.
    await pickPaint(page, paints[0]);
    await expect(byId(page, 'mix-paint-row')).toHaveCount(1);
    await pickPaint(page, paints[2]);
    await expect(byId(page, 'mix-paint-row')).toHaveCount(2);

    await expect(byId(page, 'mix-result')).toBeVisible();
    const resultHex = byId(page, 'mix-result-hex');
    await expect(resultHex).toHaveText(/^#[0-9A-F]{6}$/i);
    const initialHex = (await resultHex.innerText()).trim();

    const closest = byId(page, 'mix-closest-section');
    await expect(closest.getByTestId('match-results')).toBeVisible();
    await expect(closest.getByTestId('match-row').first()).toBeVisible();

    // Increase the first paint from 1 part to 3 parts and check the estimated color updates.
    const firstRow = byId(page, 'mix-paint-row').first();
    await firstRow.getByTestId('mix-parts-increase').click();
    await firstRow.getByTestId('mix-parts-increase').click();
    await expect(firstRow.getByTestId('mix-parts-value')).toHaveText('3');
    await expect(resultHex).not.toHaveText(initialHex);
    await expect(resultHex).toHaveText(/^#[0-9A-F]{6}$/i);
    await expect(closest.getByTestId('match-row').first()).toBeVisible();
  });

  test('opens Reach a color with ?hex= pre-filled, and links there from the paint dialog', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto('/en/recipes/mix?hex=228BA0');

    await expect(byId(page, 'mix-reach-panel')).toBeVisible();
    await expect(byId(page, 'mix-target-hex')).toHaveValue('#228BA0');
    await expect(byId(page, 'mix-reach-target-hex')).toHaveText('#228BA0');
    await expect(byId(page, 'mix-suggestions')).toBeVisible();

    // Signed-in painters also get a direct link from a paint's detail dialog.
    await page.goto(listUrl(paints[0]));
    await byId(page, 'paint-row').filter({ hasText: paints[0].name }).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('mix-this-color')).toBeVisible();
    await dialog.getByTestId('mix-this-color').click();

    await expect(page).toHaveURL(new RegExp(`/en/recipes/mix\\?hex=${paints[0].hex.replace(/^#/, '')}$`, 'i'));
    await expect(byId(page, 'mix-reach-panel')).toBeVisible();
    await expect(byId(page, 'mix-reach-target-hex')).toHaveText(paints[0].hex.toUpperCase());
  });
});
