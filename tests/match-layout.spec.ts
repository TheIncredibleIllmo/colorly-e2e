import { expect, test } from './fixtures';

// Match on a phone: the three ways in, one capture-button style, a crop that fits the screen, and toasts that go away.
test.describe('Match layout', () => {
  test.beforeEach(async ({ signInAs }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await signInAs();
  });

  test('the three switches each say what they do', async ({ page }) => {
    await page.goto('/en/match');
    const hints = { 'mode-measure': 'Point the camera', 'mode-scan': 'barcode', 'mode-read': '70.597' };
    for (const [id, text] of Object.entries(hints)) {
      await page.getByTestId(id).click();
      await expect(page.getByTestId('mode-hint')).toContainText(text);
    }
  });

  test('Scan pot separates the barcode from the typed code, and the code can be cleared', async ({ page }) => {
    await page.goto('/en/match');
    await page.getByTestId('mode-scan').click();
    await expect(page.getByTestId('scan-barcode-section')).toBeVisible();
    await expect(page.getByRole('separator')).toBeVisible();

    await page.getByTestId('code-input').fill('70.597');
    await page.getByTestId('code-clear').click();
    await expect(page.getByTestId('code-input')).toHaveValue('');
    await expect(page.getByTestId('code-clear')).toHaveCount(0);
  });

  test('the capture buttons are centered and the same size on Measure color and Read brand code', async ({ page }) => {
    await page.goto('/en/match');
    await page.getByTestId('mode-measure').click();
    await page.getByTestId('start-camera').click();
    const measure = await page.getByTestId('capture-button').boundingBox();
    await page.getByTestId('mode-read').click();
    const read = await page.getByTestId('label-capture').boundingBox();
    const width = page.viewportSize()!.width;

    for (const box of [measure!, read!]) expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThanOrEqual(3);
    expect(Math.abs(measure!.width - read!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(measure!.height - read!.height)).toBeLessThanOrEqual(1);
  });

  test('the crop of a tall photo keeps Cancel and Read this part on screen', async ({ page }) => {
    await page.goto('/en/match');
    await page.getByTestId('mode-read').click();
    await page.getByTestId('photo-input').evaluate(async (input: HTMLInputElement) => {
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 2400;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#888';
      context.fillRect(0, 0, 900, 2400);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
      const files = new DataTransfer();
      files.items.add(new File([blob], 'tall.png', { type: 'image/png' }));
      input.files = files.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await expect(page.getByTestId('crop-box')).toBeVisible();
    await expect(page.getByTestId('crop-use')).toBeInViewport();
    await expect(page.getByTestId('crop-cancel')).toBeInViewport();
    await page.getByTestId('crop-cancel').click();
    await expect(page.getByTestId('crop-box')).toHaveCount(0);
  });

  test('a barcode of another brand than the chosen one says which brand it is, and still shows the paint', async ({ page, paints }) => {
    await page.route('**/paints/lookup**', (route) =>
      route.fulfill({ json: [{ id: paints[0].id, brandId: paints[0].brandId, brand: 'Vallejo', name: paints[0].name, brandCode: paints[0].brandCode, hexCode: null, isInInventory: false, quantity: 0 }] }));
    await page.goto('/en/match');
    await page.getByTestId('mode-scan').click();
    await page.getByTestId('brand-select').click();
    await page.getByRole('option').filter({ hasNotText: 'Vallejo' }).first().click();
    await page.getByTestId('code-input').fill('8429551705974');
    await page.getByTestId('code-submit').click();

    await expect(page.getByTestId('brand-mismatch')).toContainText('belongs to Vallejo');
    await expect(page.getByTestId('scan-result')).toContainText(paints[0].name);
  });

  test('a toast goes away within a few seconds, and none comes back when the mode changes', async ({ page, paints }) => {
    await page.goto('/en/match');
    await page.getByTestId('mode-scan').click();
    await page.getByTestId('brand-select').click();
    await page.getByRole('option', { name: 'Vallejo' }).click();
    await page.getByTestId('code-input').fill(paints[0].brandCode);
    await page.getByTestId('code-submit').click();

    const toast = page.locator('[data-sonner-toast]');
    await expect(toast.first()).toBeVisible();
    await expect(toast).toHaveCount(0, { timeout: 6000 });

    await page.getByTestId('mode-measure').click();
    await page.getByTestId('mode-scan').click();
    await expect(toast).toHaveCount(0);
  });

  test('coming back to Match does not announce the last matches again', async ({ page, cameraPaint }) => {
    await page.goto('/en/match');
    await page.getByTestId('mode-measure').click();
    await page.getByTestId('start-camera').click();
    // The first frame of the fake camera can arrive after the shutter is enabled: press again until a capture is sent.
    await expect(async () => {
      const sent = page.waitForRequest((r) => r.url().endsWith('/paints/match-color') && r.method() === 'POST', { timeout: 4000 });
      await page.getByTestId('capture-button').click();
      await sent;
    }).toPass({ timeout: 25_000 });
    const announced = page.locator('[data-sonner-toast]').filter({ hasText: /match(es)? found/ });
    await expect(announced).toBeVisible({ timeout: 15_000 });
    await expect(announced).toHaveCount(0, { timeout: 6000 }); // the toast goes away on its own

    // A client-side change of screen, not a page load: the screen the router kept alive comes back.
    await page.locator('[data-testid="nav-explore-tab"]:visible').click();
    await expect(page).toHaveURL(/\/en\/explore/);
    await page.locator('[data-testid="nav-match-tab"]:visible').click();
    await expect(page.getByTestId('capture-button')).toBeVisible();
    await page.waitForTimeout(1500); // an absence check: a screen that wrongly re-announces shows its toast a moment after it appears
    expect(await announced.count()).toBe(0); // read once: a retrying check would wait out the toast's 3 seconds and pass
    expect(cameraPaint.name).toContain('Camera Target');
  });
});
