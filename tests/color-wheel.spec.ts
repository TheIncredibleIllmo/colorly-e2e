import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addToExistences, createPaint, listUrl } from './support/api';
import { ready } from './support/ready';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

const paletteHexes = (page: Page) => byId(page, 'wheel-palette-strip').locator('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-hex')));

async function typeHex(page: Page, hex: string) {
  await byId(page, 'wheel-hex-input').fill(hex);
  await byId(page, 'wheel-hex-input').press('Enter');
}

test.describe('color wheel', () => {
  test('the Match switch opens the wheel and keeps the Match tab highlighted', async ({ page, signInAs, isMobile }) => {
    await signInAs();
    await page.goto('/en/match');
    await byId(page, 'switch-color-wheel').click();
    await expect(page).toHaveURL(/\/en\/match\/wheel/);
    await expect(byId(page, 'color-wheel-view')).toBeVisible();
    await expect(byId(page, isMobile ? 'nav-match-tab' : 'nav-match')).toHaveAttribute('aria-current', 'page');
    await byId(page, 'switch-match').click();
    await expect(page).toHaveURL(/\/en\/match$/);
  });

  test('a color code, a harmony and a turn of the wheel each change the palette and the address', async ({ page, signInAs }) => {
    await signInAs();
    await page.goto('/en/match/wheel');
    await ready(byId(page, 'wheel-hex-input'));

    await typeHex(page, 'nope');
    await expect(byId(page, 'wheel-hex-error')).toBeVisible();
    await typeHex(page, '#C81E1E');
    await expect(byId(page, 'wheel-base-hex')).toHaveText('#C81E1E');
    await expect(page).toHaveURL(/hex=C81E1E/);

    // On a painter's wheel red faces green, not cyan.
    const [, opposite] = (await paletteHexes(page)) as string[];
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(opposite.slice(at, at + 2), 16));
    expect(green).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue);

    await byId(page, 'wheel-harmony-tetradic').click();
    await expect(byId(page, 'wheel-palette-strip').locator('button')).toHaveCount(4);
    await expect(page).toHaveURL(/harmony=tetradic/);
    await byId(page, 'wheel-harmony-shades').click();
    await expect(byId(page, 'wheel-palette-strip').locator('button')).toHaveCount(5);
    await byId(page, 'wheel-harmony-triadic').click();
    await expect(byId(page, 'wheel-palette-strip').locator('button')).toHaveCount(3);

    const before = await paletteHexes(page);
    await byId(page, 'wheel-base-marker').focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => paletteHexes(page)).not.toEqual(before);

    // A press on the other side of the wheel moves the base color there.
    const turned = await byId(page, 'wheel-base-hex').innerText();
    const box = (await byId(page, 'wheel-surface').boundingBox())!;
    await byId(page, 'wheel-surface').click({ position: { x: box.width * 0.5, y: box.height * 0.85 } });
    await expect(byId(page, 'wheel-base-hex')).not.toHaveText(turned);

    // The address brings the same palette back.
    const kept = await paletteHexes(page);
    await expect(page).toHaveURL(new RegExp(`hex=${kept[0]!.slice(1)}`));
    await page.reload();
    await expect.poll(() => paletteHexes(page)).toEqual(kept);
  });

  test('only paints I own, then a new project with the paints of the palette', async ({ page, request, signInAs }) => {
    const person = await signInAs();
    const stamp = Date.now().toString(36);
    await page.goto('/en/match/wheel?hex=C81E1E&harmony=complementary');
    await byId(page, 'wheel-owned-switch').click();
    await expect(byId(page, 'wheel-owned-empty')).toBeVisible();

    const paint = await createPaint(request, `Wheel Red ${stamp}`, `E2E-WH-${stamp}`, { hexCode: '#C81E1E' });
    await addToExistences(request, person.userId, paint.id);
    await page.reload();
    await byId(page, 'wheel-owned-switch').click();
    await expect(byId(page, 'wheel-match-row').first()).toContainText(paint.name);

    await byId(page, 'wheel-new-project').click();
    await expect(page).toHaveURL(new RegExp(`/en/projects/new\\?paints=${paint.id}$`));
    await expect(byId(page, 'step-selected-paint').first()).toContainText(paint.name);
    await byId(page, 'project-name').fill(`Wheel ${stamp}`);
    await byId(page, 'save-project').click();
    await expect(byId(page, 'project-title')).toHaveText(`Wheel ${stamp}`);
  });

  test('a paint opens in the wheel from its details', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await byId(page, 'paint-row').filter({ hasText: paints[0].name }).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('harmonies-toggle').click();
    await dialog.getByTestId('harmonies-open-wheel').click();
    await expect(byId(page, 'wheel-base-hex')).toHaveText(paints[0].hex);
  });

  test('nothing is cut off on a narrow phone, in either language', async ({ page, signInAs, isMobile }) => {
    test.skip(!isMobile, 'phone layout');
    await signInAs();
    await page.setViewportSize({ width: 360, height: 740 });
    for (const locale of ['en', 'es']) {
      await page.goto(`/${locale}/match/wheel?hex=C81E1E&harmony=shades`);
      await expect(byId(page, 'wheel-match-row').first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
  });
});
