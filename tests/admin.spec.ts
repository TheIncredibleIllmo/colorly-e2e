import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createPaint, makeEan13 } from './support/api';
import { signIn } from './support/auth';

/** Next keeps the screens you came from alive but hidden, so a test id can match there too: only the visible one counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

test.describe('Admin', () => {
  test('a visitor is sent to sign in, and a Painter back to Explore', async ({ page, signInAs }) => {
    await page.goto('/en/admin');
    await expect(page).toHaveURL(/\/en\/login/);
    await signInAs();
    await page.goto('/en/admin');
    await expect(page).toHaveURL(/\/en\/explore/);
    await expect(page.getByTestId('nav-admin')).toHaveCount(0);
  });

  test('an Admin finds the way in from the top bar and sees the tabs', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/explore');
    // A phone has no Admin link in the top bar; its header has a shield button instead.
    await page.locator('[data-testid="nav-admin"]:visible, [data-testid="header-admin"]:visible').click();
    await expect(page).toHaveURL(/\/en\/admin/);
    await expect(byId(page, 'admin-view')).toBeVisible();
  });

  test('users: search, suspend and restore', async ({ page, browser, signInAs }, testInfo) => {
    // The painter signs in once so the API knows them.
    const painterName = `painter-${Date.now().toString(36)}`;
    // A separate browser context, so the painter's cookie cannot get mixed up with the Admin's.
    const painterContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    await signIn(painterContext, { userId: painterName });
    const painterPage = await painterContext.newPage();
    await painterPage.goto('/en/favorites');
    await expect(painterPage.getByTestId('collection-empty')).toBeVisible();
    await painterContext.close();

    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    await byId(page, 'tab-users').click();
    await byId(page, 'users-search').fill(painterName);
    await page.keyboard.press('Enter');
    const row = byId(page, 'user-row').filter({ hasText: painterName });
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('user-status')).toHaveText('Active');

    await row.getByTestId('suspend-user').click();
    await page.getByTestId('confirm-suspend').click();
    await expect(row.getByTestId('user-status')).toHaveText('Suspended');
    await row.getByTestId('restore-user').click();
    await expect(row.getByTestId('user-status')).toHaveText('Active');
    // Changing a role also writes to Entra (Microsoft Graph), which a local run does not have: not covered here.
  });

  test('brands: add one with a name another brand already has, then a new one', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    await byId(page, 'tab-brands').click();
    const name = `E2E Brand ${Date.now().toString(36)}`;

    await byId(page, 'add-brand').click();
    await page.getByTestId('brand-name').fill('Vallejo');
    await page.getByTestId('save-brand').click();
    await expect(page.getByTestId('brand-error')).toContainText('Another brand');

    await page.getByTestId('brand-name').fill(name);
    await page.getByTestId('save-brand').click();
    const row = byId(page, 'brand-row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId('brand-status')).toHaveText('Offered');

    // Retiring keeps the brand in this list, now marked Retired.
    await row.getByTestId('edit-brand').click();
    await page.getByTestId('brand-active').uncheck();
    await page.getByTestId('save-brand').click();
    await expect(row.getByTestId('brand-status')).toHaveText('Retired');
  });

  test('import: upload a CSV, see a failed row, undo it', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    await byId(page, 'tab-import').click();
    const code = `E2EI-${Date.now().toString(36)}`;
    const csv = `brand,name,brandCode,rgbR,rgbG,rgbB\nVallejo,Import ${code},${code},10,20,30\nNoSuchBrand,Nothing,X1,1,2,3\n`;
    // The file input is hidden behind the "Choose CSV" button, so it is not filtered by visibility.
    await page.getByTestId('import-file').setInputFiles({ name: `paints-${code}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) });

    // Earlier runs left imports in the list: this run's is the one with its own file name.
    const card = byId(page, 'import-card').filter({ hasText: `paints-${code}.csv` });
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId('import-status')).toHaveText('Completed', { timeout: 30_000 });
    await expect(card.getByTestId('import-totals')).toContainText('1 failed');
    await expect(card.getByTestId('import-errors')).toBeVisible();
    // A finished import keeps a full progress bar, says when it was uploaded, and offers Undo (Cancel is for one that runs).
    await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    await expect(card.getByTestId('import-uploaded')).toContainText('Uploaded');
    await expect(card.getByTestId('cancel-import')).toHaveText('Undo import');

    await card.getByTestId('cancel-import').click();
    await expect(page.getByRole('alertdialog')).toContainText('Undo this import?');
    await page.getByTestId('confirm-cancel-import').click();
    await expect(card.getByTestId('import-status')).toHaveText('Cancelled', { timeout: 30_000 });

    // A later visit still lists it.
    await page.reload();
    await byId(page, 'tab-import').click();
    await expect(byId(page, 'import-card').filter({ hasText: `paints-${code}.csv` }).getByTestId('import-status')).toHaveText('Cancelled');
  });

  test('paints: an invalid form is refused, then add a paint, find it and mark it discontinued', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    const name = `Admin Paint ${Date.now().toString(36)}`;

    await byId(page, 'add-paint').click();
    await page.getByTestId('paint-hex').fill('nope');
    await page.getByTestId('save-paint').click();
    await expect(page.getByText('Choose a brand.')).toBeVisible();
    await expect(page.getByText('Give the paint a name.')).toBeVisible();
    await expect(page.getByText(/Use a color like/)).toBeVisible();

    await page.getByTestId('paint-brand').selectOption({ label: 'Vallejo' });
    await page.getByTestId('paint-name').fill(name);
    await page.getByTestId('paint-hex').fill('#336699');
    await page.getByTestId('paint-code').fill(`E2EP-${Date.now().toString(36)}`);
    await page.getByTestId('save-paint').click();
    await expect(page.getByTestId('paint-form')).toHaveCount(0);

    await byId(page, 'paints-search').fill(name);
    const row = byId(page, 'admin-paint-row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('#336699');

    await row.getByTestId('edit-paint').click();
    await page.getByTestId('paint-discontinued').check();
    await page.getByTestId('save-paint').click();
    await expect(row).toContainText('Discontinued');
  });

  test('paints: the newest come first, with the date they were uploaded', async ({ page, signInAs, request }) => {
    await signInAs({ role: 'Admin' });
    // Two paints one after the other through the API: the second must be listed above the first.
    const { mintToken, API_URL } = await import('./support/api');
    const headers = { Authorization: `Bearer ${await mintToken('e2e-seeder', 'Admin')}` };
    const brands = (await (await request.get(`${API_URL}/api/v1/brands`)).json()) as { id: number; name: string }[];
    const vallejo = brands.find((brand) => brand.name === 'Vallejo')!;
    const stamp = Date.now().toString(36);
    const names = [`Newest A ${stamp}`, `Newest B ${stamp}`];
    for (const [index, name] of names.entries()) {
      const response = await request.post(`${API_URL}/api/v1/paints`, { headers, data: { brandId: vallejo.id, name, hexCode: '#445566', brandCode: `E2EN-${stamp}-${index}`, category: `E2E Newest ${stamp}` } });
      expect(response.ok()).toBe(true);
      await new Promise((resolve) => setTimeout(resolve, 1100)); // CreatedAt is kept to the second at its coarsest: keep them apart
    }

    await page.goto('/en/admin');
    await expect(byId(page, 'admin-paint-row').first()).toBeVisible();
    await expect(byId(page, 'paints-tab').getByRole('columnheader', { name: 'Uploaded' })).toBeVisible();
    const rows = await byId(page, 'admin-paint-row').allInnerTexts();
    const positions = names.map((name) => rows.findIndex((text) => text.includes(name)));
    expect(positions[0]).toBeGreaterThanOrEqual(0);
    expect(positions[1]).toBeGreaterThanOrEqual(0);
    expect(positions[1]).toBeLessThan(positions[0]); // B was added after A
    await expect(byId(page, 'admin-paint-row').filter({ hasText: names[1] }).getByTestId('admin-paint-uploaded')).not.toHaveText('—');
  });

  test('brands: the logo is chosen with a button, and its file name is shown', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    await byId(page, 'tab-brands').click();
    await byId(page, 'add-brand').click();
    await expect(page.getByTestId('choose-logo')).toHaveText('Choose logo');
    await page.getByTestId('brand-logo').setInputFiles({ name: 'my-logo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
    await expect(page.getByTestId('brand-logo-name')).toHaveText('my-logo.png');
  });

  test('paints: add bottles with barcodes, see them again on edit, remove one', async ({ page, signInAs }, testInfo) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    const name = `Bottles Paint ${Date.now().toString(36)}`;
    const barcode = makeEan13(testInfo.workerIndex);

    await byId(page, 'add-paint').click();
    await page.getByTestId('paint-brand').selectOption({ label: 'Vallejo' });
    await page.getByTestId('paint-name').fill(name);
    await page.getByTestId('bottle-add').click();
    await page.getByTestId('bottle-volume').nth(0).fill('17');
    await page.getByTestId('bottle-barcode').nth(0).fill(barcode);
    await page.getByTestId('bottle-add').click();
    await page.getByTestId('bottle-volume').nth(1).fill('17');
    await page.getByTestId('save-paint').click();
    await expect(page.getByText('Two bottles cannot have the same size.')).toBeVisible();

    await page.getByTestId('bottle-volume').nth(1).fill('60');
    await page.getByTestId('bottle-code').nth(1).fill('73.602');
    await page.getByTestId('save-paint').click();
    await expect(page.getByTestId('paint-form')).toHaveCount(0);

    await byId(page, 'paints-search').fill(name);
    const row = byId(page, 'admin-paint-row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await row.getByTestId('edit-paint').click();
    await expect(page.getByTestId('bottle-row')).toHaveCount(2);
    await expect(page.getByTestId('bottle-barcode').nth(0)).toHaveValue(barcode);
    await expect(page.getByTestId('bottle-code').nth(1)).toHaveValue('73.602');

    await page.getByTestId('bottle-remove').nth(1).click();
    await page.getByTestId('save-paint').click();
    await expect(page.getByTestId('paint-form')).toHaveCount(0);
    await row.getByTestId('edit-paint').click();
    await expect(page.getByTestId('bottle-row')).toHaveCount(1);
  });
  test('paints: delete one with its trash button, then two ticked ones at once', async ({ page, signInAs, request }) => {
    await signInAs({ role: 'Admin' });
    const stamp = Date.now().toString(36);
    const [single, firstOfTwo, secondOfTwo, kept] = await Promise.all(
      ['Single', 'PairA', 'PairB', 'Kept'].map((label, index) => createPaint(request, `Delete ${label} ${stamp}`, `E2ED-${stamp}-${index}`)),
    );

    await page.goto('/en/admin');
    const search = byId(page, 'paints-search');
    const rowOf = (paint: { name: string }) => byId(page, 'admin-paint-row').filter({ hasText: paint.name });
    // The search tolerates typos, so it can also show a paint an earlier run left: count only this test's rows.
    const rows = byId(page, 'admin-paint-row').filter({ hasText: stamp });

    // One paint, with the trash button on its row and the confirmation.
    // Search by the unique stamp (contiguous substring) so both Meilisearch and SQL LIKE fallback find all four.
    await search.fill(stamp);
    await expect(rows).toHaveCount(4);
    await rowOf(single).getByTestId('delete-paint').click();
    await byId(page, 'confirm-delete-paints').click();
    await expect(rowOf(single)).toHaveCount(0);
    await expect(rows).toHaveCount(3);

    // Two ticked paints at once; the third stays.
    await rowOf(firstOfTwo).getByTestId('select-paint').click();
    await rowOf(secondOfTwo).getByTestId('select-paint').click();
    await expect(byId(page, 'delete-selected')).toContainText('(2)');
    await byId(page, 'delete-selected').click();
    await byId(page, 'confirm-delete-paints').click();
    await expect(rows).toHaveCount(1);
    await expect(rowOf(kept)).toHaveCount(1);

    // Gone after a reload too: the paints are hidden, not just removed from the screen.
    await page.reload();
    await byId(page, 'paints-search').fill(stamp);
    await expect(rows).toHaveCount(1);
    await expect(rowOf(kept)).toHaveCount(1);
  });

  test('paints: sorts by name and by barcode without an error', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');

    const tab = byId(page, 'paints-tab');
    const rows = byId(page, 'admin-paint-row');
    await expect(rows.first()).toBeVisible();

    const byNameAsc = page.waitForResponse((response) => response.url().includes('/api/v1/paints') && response.url().includes('sort=name') && response.ok());
    await byId(page, 'sort-name').click();
    await byNameAsc;
    await expect(tab.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(rows.first()).toBeVisible();
    await expect(tab.getByRole('button', { name: 'Try again' })).toHaveCount(0);

    const byNameDesc = page.waitForResponse((response) => response.url().includes('/api/v1/paints') && response.url().includes('sort=name') && response.url().includes('reverse=true') && response.ok());
    await byId(page, 'sort-name').click();
    await byNameDesc;
    await expect(tab.getByRole('columnheader', { name: 'Name' })).toHaveAttribute('aria-sort', 'descending');
    await expect(rows.first()).toBeVisible();
    await expect(tab.getByRole('button', { name: 'Try again' })).toHaveCount(0);

    const byBarcodeAsc = page.waitForResponse((response) => response.url().includes('/api/v1/paints') && response.url().includes('sort=barcode') && response.ok());
    await byId(page, 'sort-barcode').click();
    await byBarcodeAsc;
    await expect(tab.getByRole('columnheader', { name: 'Barcode' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(rows.first()).toBeVisible();
    await expect(tab.getByRole('button', { name: 'Try again' })).toHaveCount(0);

    const byBarcodeDesc = page.waitForResponse((response) => response.url().includes('/api/v1/paints') && response.url().includes('sort=barcode') && response.url().includes('reverse=true') && response.ok());
    await byId(page, 'sort-barcode').click();
    await byBarcodeDesc;
    await expect(tab.getByRole('columnheader', { name: 'Barcode' })).toHaveAttribute('aria-sort', 'descending');
    await expect(rows.first()).toBeVisible();
    await expect(tab.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  test('paints: pagination moves between pages with Next and Previous', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');

    const tab = byId(page, 'paints-tab');
    const rows = byId(page, 'admin-paint-row');
    await expect(rows.first()).toBeVisible();

    const previous = tab.getByTestId('pagination-previous');
    const next = tab.getByTestId('pagination-next');
    const pageText = tab.getByTestId('pagination-status');

    await expect(pageText).toHaveText(/^Page 1 of \d+$/);
    await expect(previous).toBeDisabled();
    // A local database has no catalog, so there may be only one page; dev has the real catalog.
    if (/of 1$/.test(await pageText.innerText())) {
      await expect(next).toBeDisabled();
      return;
    }
    await expect(next).toBeEnabled();

    const firstPageRow = await rows.first().innerText();
    await next.click();
    await expect(pageText).toHaveText(/^Page 2 of \d+$/);
    await expect(previous).toBeEnabled();
    await expect(rows.first()).not.toHaveText(firstPageRow);

    const secondPageRow = await rows.first().innerText();
    await previous.click();
    await expect(pageText).toHaveText(/^Page 1 of \d+$/);
    await expect(previous).toBeDisabled();
    await expect(rows.first()).not.toHaveText(secondPageRow);
  });

  test('users: pagination shows the first page with Previous disabled', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    await byId(page, 'tab-users').click();

    const tab = byId(page, 'users-tab');
    const rows = byId(page, 'user-row');
    await expect(rows.first()).toBeVisible();

    const previous = tab.getByTestId('pagination-previous');
    const next = tab.getByTestId('pagination-next');
    const pageText = tab.getByTestId('pagination-status');

    await expect(pageText).toHaveText(/^Page 1 of \d+$/);
    await expect(previous).toBeDisabled();

    // Creating more than a full page of users per test is too heavy; exercise Next/Previous when multiple pages already exist.
    const totalPages = Number((await pageText.innerText()).match(/^Page 1 of (\d+)$/)?.[1] ?? 1);
    if (totalPages === 1) {
      await expect(next).toBeDisabled();
      return;
    }

    await expect(next).toBeEnabled();
    const firstPageRow = await rows.first().innerText();
    await next.click();
    await expect(pageText).toHaveText(/^Page 2 of \d+$/);
    await expect(previous).toBeEnabled();
    await expect(rows.first()).not.toHaveText(firstPageRow);

    const secondPageRow = await rows.first().innerText();
    await previous.click();
    await expect(pageText).toHaveText(/^Page 1 of \d+$/);
    await expect(previous).toBeDisabled();
    await expect(rows.first()).not.toHaveText(secondPageRow);
  });
});
