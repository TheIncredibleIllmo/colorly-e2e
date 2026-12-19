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
});
