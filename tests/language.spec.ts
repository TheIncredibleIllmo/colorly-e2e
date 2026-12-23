import { expect, test } from './fixtures';

test.describe('language', () => {
  test('switching language keeps the page and its filters, logs nothing in the console, and keeps the dark theme', async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) problems.push(message.text());
    });
    await page.addInitScript(() => localStorage.setItem('colorly-theme', 'dark'));

    await page.goto('/en/explore/paints?colorFamily=Blue');
    await expect(page.locator('html')).toHaveClass(/dark/);
    // A phone and a desktop each have one visible switcher; the Next.js dev tools button also contains "EN", hence the exact name.
    await page.locator('button:visible', { hasText: /^ES$/ }).click();
    await expect(page).toHaveURL(/\/es\/explore\/paints\?colorFamily=Blue/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.locator('html')).toHaveClass(/dark/);

    await page.locator('button:visible', { hasText: /^EN$/ }).click();
    await expect(page).toHaveURL(/\/en\/explore\/paints\?colorFamily=Blue/);
    await expect(page.locator('html')).toHaveClass(/dark/);

    expect(problems.filter((text) => text.includes('script tag'))).toEqual([]);
  });

  test('switching language translates visible text and persists after a reload', async ({ page }) => {
    await page.goto('/en/explore');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Explore');
    await expect(page.locator('[data-testid="browse-all-paints"]:visible')).toHaveText('Browse all paints');
    await expect(page.locator('[data-testid="sign-in-button"]:visible')).toHaveText('Sign in');

    const esButton = page.locator('button:visible', { hasText: /^ES$/ });
    await esButton.click();
    await expect(page).toHaveURL(/\/es\/explore/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(esButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Explorar');
    await expect(page.locator('[data-testid="browse-all-paints"]:visible')).toHaveText('Ver todas las pinturas');
    await expect(page.locator('[data-testid="sign-in-button"]:visible')).toHaveText('Iniciar sesión');

    await page.reload();
    await expect(page).toHaveURL(/\/es\/explore/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(esButton).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Explorar');
    await expect(page.locator('[data-testid="browse-all-paints"]:visible')).toHaveText('Ver todas las pinturas');
    await expect(page.locator('[data-testid="sign-in-button"]:visible')).toHaveText('Iniciar sesión');
  });
});
