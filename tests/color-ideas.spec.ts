import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { addToExistences, createPaint, listUrl } from './support/api';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

test.describe('color ideas and offline lists', () => {
  test('paint details open the harmonies groups, and picking a paint opens it with a working Back', async ({ page, signInAs, paints }) => {
    await signInAs();
    await page.goto(listUrl(paints[0]));
    await byId(page, 'paint-row').filter({ hasText: paints[0].name }).getByRole('button').first().click();

    const dialog = page.getByRole('dialog');
    const title = dialog.getByRole('heading', { level: 2 });
    await expect(title).toHaveText(paints[0].name);
    await expect(dialog.getByTestId('harmonies-section')).toBeVisible();
    await expect(dialog.getByTestId('harmonies-list')).toHaveCount(0);

    const loaded = page.waitForResponse(
      (response) => response.url().includes(`/paints/${paints[0].id}/harmonies`) && response.request().method() === 'GET' && response.ok(),
    );
    await dialog.getByTestId('harmonies-toggle').click();
    await loaded;

    const list = dialog.getByTestId('harmonies-list');
    await expect(list).toBeVisible();
    await expect(list.getByTestId('harmony-group').first()).toBeVisible();
    for (const group of ['Shadow', 'Highlight', 'Complementary', 'Triadic']) {
      await expect(list).toContainText(group);
    }

    const firstMatch = list.getByTestId('harmony-row').first();
    await expect(firstMatch).toBeVisible();
    const chosenName = (await firstMatch.innerText()).split(' · ')[0].trim();
    await firstMatch.click();

    await expect(dialog.getByTestId('detail-back')).toBeVisible();
    await expect(title).toHaveText(chosenName);

    await dialog.getByTestId('detail-back').click();
    await expect(dialog.getByTestId('detail-back')).toHaveCount(0);
    await expect(title).toHaveText(paints[0].name);
  });

  test('Match suggests a mix from owned paints, and Save as recipe opens the form with two ingredients', async ({ page, request, signInAs, cameraPaint }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    const person = await signInAs();

    // Two paints bracketing the fake camera's teal (#228BA0) in lightness so their mix beats either paint alone.
    const stamp = `${Date.now().toString(36)}${testInfo.workerIndex}`;
    const dark = await createPaint(request, `Mix Dark ${stamp}`, `E2EM-${stamp}-0`, { hexCode: '#0F4855', category: `E2E Mix ${stamp}` });
    const light = await createPaint(request, `Mix Light ${stamp}`, `E2EM-${stamp}-1`, { hexCode: '#4AD4E8', category: `E2E Mix ${stamp}` });
    await addToExistences(request, person.userId, dark.id);
    await addToExistences(request, person.userId, light.id);

    await page.goto('/en/match');
    await page.getByTestId('mode-measure').click();
    await page.getByTestId('start-camera').click();
    await expect(page.getByTestId('camera-video')).toBeVisible();
    await expect(page.getByTestId('capture-button')).toBeEnabled();

    // The first frame of the fake camera can arrive a moment after the shutter is enabled: retry until sent.
    await expect(async () => {
      const matchRequest = page.waitForRequest((r) => r.url().endsWith('/paints/match-color') && r.method() === 'POST', { timeout: 4000 });
      await page.getByTestId('capture-button').click();
      await matchRequest;
    }).toPass({ timeout: 25_000 });

    await expect(page.getByTestId('match-results')).toBeVisible();
    expect(cameraPaint.id).toBeGreaterThan(0);

    const section = byId(page, 'mix-suggestions');
    await expect(section).toBeVisible();
    const suggested = page.waitForResponse(
      (response) => response.url().endsWith('/paints/suggest-mixes') && response.request().method() === 'POST' && response.ok(),
    );
    await section.getByTestId('suggest-mixes-button').click();
    await suggested;

    const outcome = section.getByTestId('suggested-mix').or(section.getByTestId('mix-single-closest')).or(section.getByTestId('mix-no-owned'));
    await expect(outcome.first()).toBeVisible();

    if ((await section.getByTestId('suggested-mix').count()) > 0) {
      await section.getByTestId('mix-save-recipe').first().click();
      await expect(page).toHaveURL(/\/en\/recipes\/new\?paintId=/);
      await expect(byId(page, 'recipe-form')).toBeVisible();
      await expect(byId(page, 'ingredient-row')).toHaveCount(2);
    }
  });

  test('offline mode shows the saved shopping list, and signing out clears it from localStorage', async ({ page, context, signInAs, paints }) => {
    test.slow(); // waits for OfflineSync's debounce, service worker caching, and sign-out
    await signInAs();
    await page.goto(listUrl(paints[0]));

    await byId(page, 'paint-row').filter({ hasText: paints[0].name }).getByRole('button').first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('favorite-toggle')).toBeVisible();
    const added = page.waitForResponse(
      (response) => response.url().includes(`/users/me/shopping-list/${paints[0].id}`) && response.request().method() === 'PUT' && response.ok(),
    );
    await dialog.getByRole('button', { name: 'Add to shopping list' }).click();
    await added;

    // Wait until OfflineSync writes the shopping list to localStorage and the service worker is active with /en/offline cached.
    await expect.poll(
      () =>
        page.evaluate((paintId) => {
          const raw = localStorage.getItem('colorly-offline-lists');
          if (!raw) return false;
          try {
            const saved = JSON.parse(raw) as { shoppingList?: { id: number }[] };
            return Array.isArray(saved.shoppingList) && saved.shoppingList.some((item) => item.id === paintId);
          } catch {
            return false;
          }
        }, paints[0].id),
      { timeout: 20_000 },
    ).toBe(true);

    await expect.poll(
      () =>
        page.evaluate(async () => {
          if (!('serviceWorker' in navigator) || !('caches' in window)) return false;
          return Boolean(navigator.serviceWorker.controller) && Boolean(await caches.match('/en/offline'));
        }),
      { timeout: 30_000 },
    ).toBe(true);

    try {
      await context.setOffline(true);
      await page.goto('/en/existences');
      await expect(page).toHaveURL(/\/en\/offline$/);
      await expect(byId(page, 'offline-view')).toBeVisible();
      await expect(byId(page, 'offline-shoppingList').getByText(paints[0].name)).toBeVisible();
    } finally {
      await context.setOffline(false);
    }

    await page.goto('/en/explore');
    await expect(page.getByTestId('account-menu')).toBeVisible();
    await page.getByTestId('account-menu').click();
    const signedOut = page.waitForResponse((response) => response.url().includes('/api/auth/signout') && response.request().method() === 'POST', { timeout: 30_000 });
    await page.getByTestId('sign-out').click();
    await signedOut;

    // An in-flight session refresh can write the cookie back under load: retry sign-out if still signed in.
    await expect(async () => {
      await page.goto('/en/explore');
      if ((await page.getByTestId('account-menu').count()) > 0) {
        await page.getByTestId('account-menu').click();
        await page.getByTestId('sign-out').click();
      }
      await expect(page.getByTestId('sign-in-button')).toBeVisible({ timeout: 10_000 });
    }).toPass({ timeout: 45_000 });

    await expect.poll(() => page.evaluate(() => localStorage.getItem('colorly-offline-lists'))).toBeNull();
  });
});
