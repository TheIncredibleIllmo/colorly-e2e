import { expect, test } from './fixtures';
import { seedBrand } from './support/api';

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
