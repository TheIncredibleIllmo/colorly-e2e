import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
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

  test('import: upload a CSV, see a failed row, cancel it', async ({ page, signInAs }) => {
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

    await card.getByTestId('cancel-import').click();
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

  test('paints: add bottles with barcodes, see them again on edit, remove one', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/admin');
    const name = `Bottles Paint ${Date.now().toString(36)}`;
    const body = `2${Date.now().toString().slice(-11)}`; // 12 digits; the 13th is the check digit
    const checkDigit = (digits: string) => (10 - (digits.split('').reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
    const barcode = `${body}${checkDigit(body)}`;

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
});
