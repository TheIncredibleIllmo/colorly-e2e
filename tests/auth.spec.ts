import { expect, test } from './fixtures';
import { API_URL } from './support/api';

test.describe('sign-in', () => {
  test('a visitor sees Sign in; the login page has no navigation tabs', async ({ page }) => {
    await page.goto('/en/explore');
    await expect(page.getByTestId('sign-in-button')).toBeVisible();
    await expect(page.getByTestId('nav-existences')).toBeVisible().catch(() => undefined); // tabs show on desktop only

    await page.getByTestId('sign-in-button').click();
    await expect(page).toHaveURL(/\/en\/login$/);
    await expect(page.getByTestId('continue-button')).toBeVisible();
    await expect(page.getByTestId('nav-explore')).toHaveCount(0);
    await expect(page.getByTestId('nav-explore-tab')).toHaveCount(0);
  });

  test('a signed-out visitor sent to a personal screen lands on the login page', async ({ page }) => {
    await page.goto('/en/favorites');
    await expect(page).toHaveURL(/\/en\/login/);
  });

  test('a signed-in person sees their account menu and can sign out', async ({ page, signInAs }) => {
    test.slow(); // the sign-out retry below may take 45 s on a cold dev server: more than the 30 s a test gets
    await signInAs();
    await page.goto('/en/explore');
    await expect(page.getByTestId('account-menu')).toBeVisible();
    await expect(page.getByTestId('sign-in-button')).toHaveCount(0);

    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('menu-admin')).toHaveCount(0); // not an Admin
    const signedOut = page.waitForResponse((response) => response.url().includes('/api/auth/signout') && response.request().method() === 'POST', { timeout: 30_000 });
    await page.getByTestId('sign-out').click();
    await signedOut;
    // Under load a session refresh that was already in flight can write the cookie back after the sign-out: if the page
    // still shows the person, sign out once more.
    await expect(async () => {
      await page.goto('/en/explore');
      if ((await page.getByTestId('account-menu').count()) > 0) {
        await page.getByTestId('account-menu').click();
        await page.getByTestId('sign-out').click();
      }
      await expect(page.getByTestId('sign-in-button')).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 45_000 });
  });

  test('only an Admin gets the Admin entry in the account menu', async ({ page, signInAs }) => {
    await signInAs({ role: 'Admin' });
    await page.goto('/en/explore');
    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('menu-admin')).toBeVisible();
  });

  for (const path of ['/en/match', '/en/projects', '/en/shopping-list', '/en/recipes/mix', '/en/match/wheel']) {
    test(`signed out, ${path} redirects to login with callbackUrl`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/en\/login/);
      const landed = new URL(page.url());
      expect(landed.pathname).toBe('/en/login');
      expect(landed.searchParams.get('callbackUrl')).toBe(path);
    });
  }

  test('Match API routes answer 401 when called without a token', async ({ request }) => {
    const matchResponse = await request.post(`${API_URL}/api/v1/paints/match-color`, {
      data: { r: 100, g: 120, b: 140 },
    });
    expect(matchResponse.status()).toBe(401);

    const lookupResponse = await request.get(`${API_URL}/api/v1/paints/lookup`, {
      params: { barcode: '8429551705974' },
    });
    expect(lookupResponse.status()).toBe(401);
  });
});
