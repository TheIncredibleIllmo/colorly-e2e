import { expect, test } from './fixtures';
import { listUrl, seedBrand } from './support/api';

test.describe('Explore: a brand page', () => {
  test('a brand with many categories has a search box that filters the tiles', async ({ page, browser }, testInfo) => {
    const context = await browser.newContext();
    const categories = ['Alpha Range', 'Beta Range', 'Gamma Range', 'Delta Range', 'Epsilon Range', 'Zeta Range', 'Eta Range', 'Theta Range', 'Crème Brûlée'];
    const brand = await seedBrand(context.request, `cat${Date.now().toString(36)}${testInfo.workerIndex}`, categories);
    await context.close();

    await page.goto(`/en/explore/${brand.slug}`);
    const search = page.getByTestId('category-search');
    await expect(search).toBeVisible();
    await expect(page.getByRole('link')).toContainText([/All E2E Brand/]);

    await search.fill('beta');
    await expect(page.getByRole('link', { name: /Beta Range/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Gamma Range/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /All E2E Brand/ })).toBeVisible(); // the all-paints tile stays

    await search.fill('creme brulee'); // accents do not matter
    await expect(page.getByRole('link', { name: /Crème Brûlée/ })).toBeVisible();

    await search.fill('zzzz');
    await expect(page.getByTestId('no-categories-match')).toBeVisible();
  });
});

test.describe('Explore: read retries', () => {
  test('the paint list recovers by itself when its first request fails once with 500, with no red toast', async ({ page, paints }) => {
    let calls = 0;
    await page.route('**/api/v1/paints?*', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      calls += 1;
      if (calls === 1) {
        return route.fulfill({
          status: 500,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify({ title: 'Server error' }),
        });
      }
      return route.continue();
    });

    await page.goto(listUrl(paints[0]));
    await expect(page.getByTestId('paint-row')).toHaveCount(3);
    expect(calls).toBeGreaterThanOrEqual(2);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  });

  test('the paint list shows the error with Try again when every call fails, and Try again works once failures stop', async ({ page, paints }) => {
    let fail = true;
    let failedCalls = 0;
    await page.route('**/api/v1/paints?*', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      if (fail) {
        failedCalls += 1;
        return route.fulfill({
          status: 500,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify({ title: 'Server error' }),
        });
      }
      return route.continue();
    });

    await page.goto(listUrl(paints[0]));
    // One initial call plus two automatic retries before the error and Try again button show.
    await expect(page.getByRole('alert').filter({ hasText: 'This could not be loaded.' }).first()).toBeVisible({ timeout: 15_000 });
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible();
    expect(failedCalls).toBeGreaterThanOrEqual(3);

    fail = false;
    await retry.click();
    await expect(page.getByTestId('paint-row')).toHaveCount(3);
    await expect(retry).toHaveCount(0);
  });
});
