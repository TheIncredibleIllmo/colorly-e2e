import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addToExistences, addToShoppingList, createRecipe, listUrl, type SeededPaint } from './support/api';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);
const shoppingRow = (page: Page, paint: SeededPaint) => byId(page, 'shopping-list-row').filter({ hasText: paint.name });
const paintRow = (page: Page, paint: SeededPaint) => byId(page, 'paint-row').filter({ hasText: paint.name });

test.describe('shopping list', () => {
  test('adding from paint details puts the paint on the list, and the Existences switch goes both ways while keeping the Existences tab highlighted', async ({ page, signInAs, paints, isMobile }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await paintRow(page, paints[0]).getByRole('button').first().click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('favorite-toggle')).toBeVisible(); // wait until the session is ready so the action is a button, not a login link
    const added = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}`) && response.request().method() === 'PUT' && response.ok(),
    );
    await dialog.getByRole('button', { name: 'Add to shopping list' }).click();
    await added;

    await page.goto('/en/shopping-list');
    await expect(shoppingRow(page, paints[0])).toBeVisible();

    const existencesTab = byId(page, isMobile ? 'nav-existences-tab' : 'nav-existences');
    await expect(byId(page, 'switch-shopping-list')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-existences')).not.toHaveAttribute('aria-current', 'page');
    await expect(existencesTab).toHaveAttribute('aria-current', 'page');

    await byId(page, 'switch-existences').click();
    await expect(page).toHaveURL(/\/en\/existences$/);
    await expect(byId(page, 'switch-existences')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-shopping-list')).not.toHaveAttribute('aria-current', 'page');
    await expect(existencesTab).toHaveAttribute('aria-current', 'page');

    await byId(page, 'switch-shopping-list').click();
    await expect(page).toHaveURL(/\/en\/shopping-list$/);
    await expect(byId(page, 'switch-shopping-list')).toHaveAttribute('aria-current', 'page');
    await expect(existencesTab).toHaveAttribute('aria-current', 'page');
    await expect(shoppingRow(page, paints[0])).toBeVisible();
  });

  test('the stepper changes how many to buy and keeps the count after a reload', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    await addToShoppingList(request, person.userId, paints[0].id);

    await page.goto('/en/shopping-list');
    const row = shoppingRow(page, paints[0]);
    await expect(row.getByTestId('quantity-value')).toHaveText('1');
    await expect(row.getByRole('button', { name: 'One less pot' })).toBeDisabled();

    const savedTwo = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}`) && response.url().includes('quantity=2') && response.request().method() === 'PUT' && response.ok(),
    );
    await row.getByRole('button', { name: 'One more pot' }).click();
    await savedTwo;
    await expect(row.getByTestId('quantity-value')).toHaveText('2');

    const savedThree = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}`) && response.url().includes('quantity=3') && response.request().method() === 'PUT' && response.ok(),
    );
    await row.getByRole('button', { name: 'One more pot' }).click();
    await savedThree;
    await expect(row.getByTestId('quantity-value')).toHaveText('3');

    const savedBack = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}`) && response.url().includes('quantity=2') && response.request().method() === 'PUT' && response.ok(),
    );
    await row.getByRole('button', { name: 'One less pot' }).click();
    await savedBack;
    await expect(row.getByTestId('quantity-value')).toHaveText('2');

    await page.reload();
    await expect(shoppingRow(page, paints[0]).getByTestId('quantity-value')).toHaveText('2');
  });

  test('Bought removes the row and puts that many pots in Existences', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    await addToShoppingList(request, person.userId, paints[0].id, 3);

    await page.goto('/en/shopping-list');
    const row = shoppingRow(page, paints[0]);
    await expect(row.getByTestId('quantity-value')).toHaveText('3');

    const bought = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}/bought`) && response.request().method() === 'POST' && response.ok(),
    );
    await row.getByTestId('shopping-bought').click();
    await bought;

    await expect(byId(page, 'shopping-list-row')).toHaveCount(0);
    await expect(byId(page, 'shopping-list-empty')).toBeVisible();

    await byId(page, 'switch-existences').click();
    await expect(page).toHaveURL(/\/en\/existences$/);
    await expect(paintRow(page, paints[0]).getByTestId('pot-count')).toHaveText('3 pots');
  });

  test('Running low in Existences puts the paint on the shopping list with its badge', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    await addToExistences(request, person.userId, paints[0].id);

    await page.goto('/en/existences');
    const lowToggle = paintRow(page, paints[0]).getByTestId('running-low-toggle');
    await expect(lowToggle).toHaveAttribute('aria-pressed', 'false');

    const saved = page.waitForResponse(
      (response) => response.url().includes(`/users/me/inventory/${paints[0].id}/low`) && response.request().method() === 'PUT' && response.ok(),
    );
    await lowToggle.click();
    await saved;
    await expect(lowToggle).toHaveAttribute('aria-pressed', 'true');

    await byId(page, 'switch-shopping-list').click();
    await expect(page).toHaveURL(/\/en\/shopping-list$/);
    const row = shoppingRow(page, paints[0]);
    await expect(row).toBeVisible();
    await expect(row.getByTestId('shopping-low-badge')).toHaveText('Running low');
  });

  test('a recipe shows owned and missing marks, and Add missing paints adds only the missing one', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    await addToExistences(request, person.userId, paints[0].id);
    const recipe = await createRecipe(request, person.userId, {
      name: `Shopping Recipe ${Date.now().toString(36)}`,
      ingredients: [
        { paintId: paints[0].id, ratio: 0.5, order: 0 },
        { paintId: paints[1].id, ratio: 0.5, order: 1 },
      ],
    });

    await page.goto(`/en/recipes/${recipe.id}`);
    const ownedRow = byId(page, 'recipe-ingredient').filter({ hasText: paints[0].name });
    const missingRow = byId(page, 'recipe-ingredient').filter({ hasText: paints[1].name });
    await expect(ownedRow.getByTestId('ingredient-owned')).toHaveText('You have it');
    await expect(ownedRow.getByTestId('ingredient-missing')).toHaveCount(0);
    await expect(missingRow.getByTestId('ingredient-missing')).toHaveText("You don't have it");
    await expect(missingRow.getByTestId('ingredient-owned')).toHaveCount(0);

    const added = page.waitForResponse(
      (response) => response.url().includes('/users/me/shopping-list/from-recipes') && response.request().method() === 'POST' && response.ok(),
    );
    await byId(page, 'add-missing-to-shopping-list').click();
    await added;

    await page.goto('/en/shopping-list');
    await expect(byId(page, 'shopping-list-row')).toHaveCount(1);
    await expect(shoppingRow(page, paints[1])).toBeVisible();
    await expect(shoppingRow(page, paints[0])).toHaveCount(0);
  });

  test('a visitor who is not signed in is sent to sign in', async ({ page }) => {
    await page.goto('/en/shopping-list');
    await expect(page).toHaveURL(/\/en\/login/);
  });
});
