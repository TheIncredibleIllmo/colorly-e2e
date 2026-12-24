import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { API_URL, createPaint, listUrl, makeEan13, mintToken, type SeededPaint, seedBrand } from './support/api';

const row = (page: Page, paint: SeededPaint) => page.getByTestId('paint-row').filter({ hasText: paint.name });
const sortMenu = (page: Page) => page.getByRole('combobox', { name: 'Sort' });

/** Clicks a toggle and waits until the API has saved it, so leaving the page cannot cancel the call. */
async function press(page: Page, button: ReturnType<Page['getByTestId']>) {
  const saved = page.waitForResponse((response) => /\/users\/me\/(favorite-paints|inventory)\//.test(response.url()) && response.request().method() !== 'OPTIONS' && response.ok());
  await button.click();
  await saved;
}

// The paint lists: Explore, Favorites and Existences share one filter bar, one row and one pair of toggles.
test.describe('paint lists', () => {
  test('each list names its default order, and Code sorts by brand code', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await expect(sortMenu(page)).toContainText('Sort: Name');
    await page.goto('/en/favorites');
    await expect(sortMenu(page)).toContainText('Sort: Recently saved');
    await page.goto('/en/existences');
    await expect(sortMenu(page)).toContainText('Sort: Recently added');

    // The three seeded paints have codes E2E-<run>-0, -1, -2: Code lists them in that order, whatever order they were added in.
    await page.goto(`${listUrl(paints[0])}&sort=code`);
    await expect(sortMenu(page)).toContainText('Sort: Code');
    await expect(page.getByTestId('paint-row')).toHaveCount(3);
    await expect(page.getByTestId('paint-row')).toHaveText([new RegExp(paints[0].name), new RegExp(paints[1].name), new RegExp(paints[2].name)]);
  });

  test('a brand list filters by category, and neither Category nor Catalog order is a sort', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(`/en/explore/paints?brandId=${paints[0].brandId}`);
    await sortMenu(page).click();
    await expect(page.getByRole('option', { name: 'Sort: Category' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Sort: Catalog order' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Sort: Name' }).click(); // closes the menu
    await expect(page.getByRole('listbox')).toHaveCount(0);

    await page.getByRole('combobox', { name: 'All categories' }).click();
    await page.getByRole('option', { name: paints[0].category }).click();
    await expect(page).toHaveURL(/category=/);
    await expect(page.getByTestId('paint-row')).toHaveCount(3);
  });

  test('the box in Favorites and the heart in Existences stay in step with the other list', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await press(page, row(page, paints[0]).getByTestId('favorite-toggle'));

    // A favorite that is not owned shows an empty box, and pressing it puts the paint in Existences.
    await page.goto('/en/favorites');
    const box = row(page, paints[0]).getByTestId('existence-toggle');
    await expect(box).toHaveAttribute('aria-pressed', 'false');
    await press(page, box);
    await expect(box).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(row(page, paints[0]).getByTestId('existence-toggle')).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/en/existences');
    await expect(row(page, paints[0]).getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the heart and the box say what they do when hovered', async ({ page, signInAs, paints, isMobile }) => {
    test.skip(isMobile, 'A phone has no hover.');
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await row(page, paints[0]).getByTestId('favorite-toggle').hover();
    await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Add to favorites');
    await row(page, paints[0]).getByTestId('existence-toggle').hover();
    await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toHaveText('Add to Existences');
  });

  test('the paint dialog has the heart and the box too', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await row(page, paints[0]).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await press(page, dialog.getByTestId('favorite-toggle'));
    await expect(dialog.getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
    await press(page, dialog.getByTestId('existence-toggle'));
    await page.keyboard.press('Escape');

    // The row behind the dialog moved with it.
    await expect(row(page, paints[0]).getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, paints[0]).getByTestId('existence-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a heart pressed in the dialog of Favorites can be pressed again after the row leaves the list', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[1]));
    await press(page, row(page, paints[1]).getByTestId('favorite-toggle'));
    await page.goto('/en/favorites');
    await row(page, paints[1]).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await press(page, dialog.getByTestId('favorite-toggle')); // un-heart: the row is dropped from Favorites
    await expect(dialog.getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'false');
    await press(page, dialog.getByTestId('favorite-toggle'));
    await expect(dialog.getByTestId('favorite-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  test('the No color chip finds the paints that have no color', async ({ page, browser }, testInfo) => {
    const request = await browser.newContext();
    const brand = await seedBrand(request.request, `nc${Date.now().toString(36)}${testInfo.workerIndex}`, ['Inks'], { noColor: true });
    await request.close();

    await page.goto(`/en/explore/paints?brandId=${brand.id}`);
    await expect(page.getByTestId('paint-row')).toHaveCount(2);
    await page.getByRole('button', { name: 'No color' }).click();
    await expect(page.getByTestId('paint-row')).toHaveCount(1);
    await expect(page.getByTestId('paint-row')).toContainText('Clear Varnish');
    await expect(page).toHaveURL(/colorFamily=None/);
  });

  test('a paint with an otherBarcodes entry is found by lookup with either barcode, and its dialog shows the other one', async ({ page, request, paints }, testInfo) => {
    const stamp = `${Date.now().toString(36)}${testInfo.workerIndex}`;
    const category = `E2E Barcodes ${stamp}`;
    const primaryBarcode = makeEan13(testInfo.workerIndex);
    const otherBarcode = makeEan13(testInfo.workerIndex);
    const created = await createPaint(request, `Barcode Paint ${stamp}`, `E2EBC-${stamp}`, {
      category,
      packages: [{ volumeMl: 17, barcode: primaryBarcode }],
      otherBarcodes: [otherBarcode],
    });

    const headers = { Authorization: `Bearer ${await mintToken(`e2e-lookup-${stamp}`)}` };
    for (const barcode of [primaryBarcode, otherBarcode]) {
      const response = await request.get(`${API_URL}/api/v1/paints/lookup`, { headers, params: { barcode } });
      expect(response.ok()).toBe(true);
      const found = (await response.json()) as { id: number; name: string }[];
      expect(found).toHaveLength(1);
      expect(found[0].id).toBe(created.id);
      expect(found[0].name).toBe(created.name);
    }

    await page.goto(`/en/explore/paints?brandId=${paints[0].brandId}&category=${encodeURIComponent(category)}`);
    await page.getByTestId('paint-row').filter({ hasText: created.name }).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(primaryBarcode);
    await expect(dialog.getByTestId('other-barcodes')).toContainText(otherBarcode);
  });
});
