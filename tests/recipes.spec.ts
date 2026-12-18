import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { SeededPaint } from './support/api';
import { signIn } from './support/auth';

/** Next keeps the screens you came from alive but hidden, so a test id can match there too: only the visible one counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

/** Searches the picker for the paint's name and picks it. */
async function addIngredient(page: Page, paint: SeededPaint) {
  await byId(page, 'picker-search').fill(paint.name);
  await byId(page, 'picker-option').filter({ hasText: paint.name }).first().click();
}

async function setRatio(page: Page, index: number, ratio: string) {
  await byId(page, 'ingredient-ratio').nth(index).fill(ratio);
}

test.describe('recipes', () => {
  test('a visitor is sent to sign in', async ({ page }) => {
    await page.goto('/en/recipes');
    await expect(page).toHaveURL(/\/en\/login/);
  });

  test('a new person has no recipes and is offered to create one', async ({ page, signInAs }) => {
    await signInAs();
    await page.goto('/en/recipes');
    await expect(byId(page, 'recipes-empty')).toBeVisible();
  });

  test('create, see, edit and delete a recipe', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('Pale flesh');

    await addIngredient(page, paints[0]);
    await addIngredient(page, paints[1]);
    // The first ingredient starts at 1, so the total is wrong until the ratios are set.
    await expect(byId(page, 'ingredient-row')).toHaveCount(2);
    await setRatio(page, 0, '0.7');
    await setRatio(page, 1, '0.2');
    await expect(byId(page, 'ratio-total')).toContainText('0.90');
    await byId(page, 'save-recipe').click();
    await expect(page.getByText('The ratios must add up to 1.00.')).toBeVisible();

    await setRatio(page, 1, '0.3');
    await expect(byId(page, 'ratio-total')).toContainText('1.00');
    await byId(page, 'save-recipe').click();

    await expect(byId(page, 'recipe-title')).toHaveText('Pale flesh');
    await expect(byId(page, 'recipe-ingredient')).toHaveCount(2);
    await expect(byId(page, 'recipe-ingredient').first()).toContainText('70%');

    await byId(page, 'edit-recipe').click();
    await byId(page, 'recipe-name').fill('Paler flesh');
    await byId(page, 'remove-ingredient').nth(1).click();
    await setRatio(page, 0, '1');
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-title')).toHaveText('Paler flesh');
    await expect(byId(page, 'recipe-ingredient')).toHaveCount(1);

    await page.goto('/en/recipes');
    await expect(byId(page, 'recipe-card')).toHaveCount(1);
    await byId(page, 'recipe-card').click();

    await byId(page, 'delete-recipe').click();
    await byId(page, 'confirm-delete').click();
    await expect(byId(page, 'recipes-empty')).toBeVisible();
  });

  test("one person cannot open another's recipe", async ({ page, browser, signInAs, paints }, testInfo) => {
    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('Private');
    await addIngredient(page, paints[0]);
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-title')).toHaveText('Private');
    const url = page.url();

    // Someone else, in a browser of their own, so the two cookies cannot get mixed up.
    const other = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    await signIn(other, { userId: `other-${Date.now().toString(36)}` });
    const otherPage = await other.newPage();
    await otherPage.goto(url);
    await expect(otherPage.getByTestId('recipe-not-found')).toBeVisible();
    await other.close();
  });

  test('converts a recipe to another brand', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('To convert');
    await addIngredient(page, paints[0]);
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-title')).toBeVisible();

    const options = byId(page, 'convert-brand').locator('option:not([value=""])');
    await expect(options.first()).toBeAttached();
    await byId(page, 'convert-brand').selectOption({ index: 1 });
    await byId(page, 'convert-go').click();
    await expect(byId(page, 'convert-result')).toBeVisible();
    await expect(byId(page, 'converted-row')).toHaveCount(1);
  });
});
