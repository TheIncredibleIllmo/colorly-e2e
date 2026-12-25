import type { Locator } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Waits until React has taken over this element. Before that the server's HTML is on screen, but a click or typing is
 * lost. A quiet network does not mean ready: on a slow build agent the page is still starting.
 */
export async function ready(element: Locator) {
  await expect
    .poll(() => element.evaluate((node) => Object.keys(node).some((key) => key.startsWith('__reactProps'))), { timeout: 20_000 })
    .toBe(true);
}
