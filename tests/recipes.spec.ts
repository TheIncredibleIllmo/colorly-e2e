import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createPaint, deletePaintsAsAdmin } from './support/api';
import { signIn } from './support/auth';

/** Next keeps the screens you came from alive but hidden, so a test id can match there too: only the visible one counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

/** Searches the picker for the paint's name and picks it. */
async function addIngredient(page: Page, paint: { name: string }) {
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

  test('a recipe has a back button to the list', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('Back and forth');
    await addIngredient(page, paints[0]);
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-title')).toHaveText('Back and forth');

    await byId(page, 'back-to-recipes').click();
    await expect(page).toHaveURL(/\/en\/recipes$/);
    await expect(byId(page, 'recipe-card')).toHaveCount(1);
  });

  test('the delete icon sits inside the recipe card, on its right', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('Inside the card');
    await addIngredient(page, paints[0]);
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-title')).toHaveText('Inside the card');

    await page.goto('/en/recipes');
    const card = page.locator('[data-slot="card"]:visible').filter({ has: byId(page, 'delete-recipe-card') });
    const recipe = byId(page, 'recipe-card');
    const remove = byId(page, 'delete-recipe-card');
    const cardBox = await card.boundingBox();
    const recipeBox = await recipe.boundingBox();
    const removeBox = await remove.boundingBox();
    expect(cardBox && recipeBox && removeBox).toBeTruthy();
    // Inside the card's edges, to the right of the recipe, and not outside the box.
    expect(removeBox!.x).toBeGreaterThanOrEqual(recipeBox!.x + recipeBox!.width - 1);
    expect(removeBox!.x + removeBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
    expect(removeBox!.y).toBeGreaterThanOrEqual(cardBox!.y - 1);
    expect(removeBox!.y + removeBox!.height).toBeLessThanOrEqual(cardBox!.y + cardBox!.height + 1);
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
  test("a deleted paint's ingredient is hidden and the owner is told", async ({ page, signInAs, request }) => {
    const stamp = Date.now().toString(36);
    const first = await createPaint(request, `Recipe Gone A ${stamp}`, `E2ER-${stamp}-0`);
    const second = await createPaint(request, `Recipe Gone B ${stamp}`, `E2ER-${stamp}-1`);

    await signInAs();
    await page.goto('/en/recipes/new');
    await byId(page, 'recipe-name').fill('Loses paints');
    await addIngredient(page, first);
    await addIngredient(page, second);
    await setRatio(page, 0, '0.5');
    await setRatio(page, 1, '0.5');
    await byId(page, 'save-recipe').click();
    await expect(byId(page, 'recipe-ingredient')).toHaveCount(2);
    await expect(byId(page, 'missing-ingredients')).toHaveCount(0);
    const url = page.url();

    // An Admin deletes one paint: the recipe stays, with one line and a notice.
    await deletePaintsAsAdmin(request, [first.id]);
    await page.goto(url);
    await expect(byId(page, 'recipe-ingredient')).toHaveCount(1);
    await expect(byId(page, 'recipe-ingredient')).not.toContainText(first.name);
    await expect(byId(page, 'missing-ingredients')).toContainText('1 ingredient was removed');
    await page.goto('/en/recipes');
    await expect(byId(page, 'recipe-missing')).toContainText('1 ingredient removed');

    // And the other one: no lines are left, and converting is not offered.
    await deletePaintsAsAdmin(request, [second.id]);
    await page.goto(url);
    await expect(byId(page, 'recipe-ingredient')).toHaveCount(0);
    await expect(byId(page, 'missing-ingredients')).toContainText('All the ingredients were removed');
    await expect(byId(page, 'convert-go')).toBeDisabled();
  });
});
