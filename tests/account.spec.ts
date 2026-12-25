import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { signIn } from './support/auth';
import { ready } from './support/ready';

const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

// A valid 1x1 PNG: the wrong size for the API, so the browser-side checks are what these tests cover.
const png = () => Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test.describe('Account', () => {
  // Warm up the web app once before the Account tests so signOut's redirect does not hit a cold server.
  test.beforeAll(async ({ browser }, testInfo) => {
    test.setTimeout(60_000);
    const context = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    try {
      const page = await context.newPage();
      await page.goto('/en/explore');
      await page.goto('/en/account');
    } finally {
      await context.close();
    }
  });

  test('a visitor is sent to sign in; the menu leads to Account', async ({ page, signInAs }) => {
    await page.goto('/en/account');
    await expect(page).toHaveURL(/\/en\/login/);
    await signInAs();
    await page.goto('/en/explore');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('menu-account').click();
    await expect(byId(page, 'account-view')).toBeVisible();
  });

  test('a photo of the wrong type or size is refused before it is sent', async ({ page, signInAs }) => {
    await signInAs();
    await page.goto('/en/account');
    await page.waitForLoadState('networkidle'); // hydrated: the file input's handler is attached
    // On a slow agent the network goes quiet before the page is hydrated, and a file chosen then is ignored: choose again.
    await expect(async () => {
      await page.getByTestId('photo-file').setInputFiles({ name: 'a.gif', mimeType: 'image/gif', buffer: png() });
      await expect(page.getByTestId('photo-error')).toContainText('JPEG, PNG or WebP', { timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    await page.getByTestId('photo-file').setInputFiles({ name: 'tiny.png', mimeType: 'image/png', buffer: png() });
    await expect(page.getByTestId('photo-error')).toContainText('too small or too big'); // the size limits are checked in the browser; the copy is messages/en.json "size"
  });

  test('deleting the account needs the word DELETE, then signs the person out', async ({ page, signInAs }) => {
    test.slow();
    await signInAs();
    await page.goto('/en/account');
    await page.waitForLoadState('networkidle');
    await byId(page, 'delete-account').click();
    const confirm = page.getByTestId('confirm-delete-account');
    await expect(confirm).toBeDisabled();
    await page.getByTestId('delete-confirmation').fill('delete');
    await expect(confirm).toBeDisabled();
    await page.getByTestId('delete-confirmation').fill('DELETE');
    const deleted = page.waitForResponse((response) => response.url().endsWith('/users/me') && response.request().method() === 'DELETE', { timeout: 30_000 });
    const signedOut = page.waitForResponse((response) => response.url().includes('/api/auth/signout') && response.request().method() === 'POST', { timeout: 30_000 });
    await confirm.click();
    expect((await deleted).status()).toBe(204);
    await signedOut;
    await expect(page).toHaveURL(/\/en\/explore/, { timeout: 30_000 });
    await expect(page.getByTestId('sign-in-button')).toBeVisible({ timeout: 30_000 });
  });

  test('the language chosen is saved to the account', async ({ page, signInAs }) => {
    await signInAs();
    await page.goto('/en/account');
    await page.waitForLoadState('networkidle');
    const saved = page.waitForResponse((response) => response.url().endsWith('/users/me/locale') && response.request().method() === 'PATCH');
    const spanish = byId(page, 'account-view').getByRole('button', { name: 'ES' });
    await ready(spanish);
    await spanish.click();
    expect((await saved).status()).toBe(204);
    await expect(page).toHaveURL(/\/es\/account/);
  });

  test('signing in on another device opens the app in the saved language', async ({ page, browser, signInAs }, testInfo) => {
    const person = await signInAs();
    await page.goto('/en/account');
    await page.waitForLoadState('networkidle');
    const saved = page.waitForResponse((response) => response.url().endsWith('/users/me/locale') && response.request().method() === 'PATCH');
    const spanish = byId(page, 'account-view').getByRole('button', { name: 'ES' });
    await ready(spanish);
    await spanish.click();
    expect((await saved).status()).toBe(204);

    // The same person in a fresh browser (no language cookie): the English page switches to Spanish.
    const device = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    await signIn(device, person);
    const devicePage = await device.newPage();
    await devicePage.goto('/en/explore');
    await expect(devicePage).toHaveURL(/\/es\/explore/);
    await device.close();
  });
});
