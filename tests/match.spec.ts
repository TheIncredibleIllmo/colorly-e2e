import { expect, test } from './fixtures';
import { CAMERA_RGB, CAMERA_TOLERANCE } from './support/camera';

test.describe('Match', () => {
  test('a desktop gets a hand-off with a QR code, and never asks for the camera', async ({ page, signInAs, browserName }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop');
    await signInAs();
    let askedForCamera = false;
    await page.addInitScript(() => {
      const original = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
      if (original) navigator.mediaDevices.getUserMedia = (...args) => { (window as unknown as { __asked: boolean }).__asked = true; return original(...args); };
    });
    await page.goto('/en/match');
    await expect(page.getByTestId('match-handoff')).toBeVisible();
    await expect(page.getByTestId('match-qr')).toBeVisible();
    askedForCamera = await page.evaluate(() => Boolean((window as unknown as { __asked?: boolean }).__asked));
    expect(askedForCamera).toBe(false);
    expect(browserName).toBe('chromium');
  });

  test('a phone shows its camera and matches the color it sees', async ({ page, signInAs, cameraPaint }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await signInAs();
    await page.goto('/en/match');
    await page.getByTestId('mode-measure').click();
    await page.getByTestId('start-camera').click(); // the camera opens on a tap, so a refreshed page does not prompt by itself
    await expect(page.getByTestId('camera-video')).toBeVisible();
    await expect(page.getByTestId('capture-button')).toBeEnabled(); // the camera is open

    // The first frame of the fake camera can arrive a moment after the shutter is enabled: press again until it is sent.
    let sent!: { r: number; g: number; b: number };
    await expect(async () => {
      const request = page.waitForRequest((r) => r.url().endsWith('/paints/match-color') && r.method() === 'POST', { timeout: 4000 });
      await page.getByTestId('capture-button').click();
      sent = (await request).postDataJSON() as { r: number; g: number; b: number };
    }).toPass({ timeout: 25_000 });
    for (const channel of ['r', 'g', 'b'] as const) expect(Math.abs(sent[channel] - CAMERA_RGB[channel])).toBeLessThanOrEqual(CAMERA_TOLERANCE);

    await expect(page.getByTestId('match-results')).toBeVisible();
    // Earlier runs left paints of this exact color too, so "closest" is any camera target, not necessarily this run's.
    const best = page.getByTestId('match-row').first();
    await expect(best).toContainText('Camera Target');
    expect(cameraPaint.name).toContain('Camera Target');
    const confidence = Number((await best.getByTestId('match-confidence').innerText()).replace(/\D/g, ''));
    expect(confidence).toBeGreaterThanOrEqual(90);
  });

  test('a phone opens Match on Scan pot, before Read brand code and Measure color', async ({ page, signInAs }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await signInAs();
    await page.goto('/en/match');
    await expect(page.getByTestId('mode-scan')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('scan-barcode-section')).toBeVisible();
    await expect(page.getByTestId('start-camera')).toHaveCount(0);
    const order = await page.locator('[data-testid^="mode-"]:not([data-testid="mode-hint"])').evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute('data-testid')));
    expect(order).toEqual(['mode-scan', 'mode-read', 'mode-measure']);
  });

  test('a phone can scan a pot by typing its code, and add it to Existences', async ({ page, signInAs, paints }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await signInAs();
    await page.goto('/en/match');
    await page.getByTestId('mode-scan').click();
    await page.getByTestId('brand-select').click();
    await page.getByRole('option', { name: 'Vallejo' }).click();
    await page.getByTestId('code-input').fill(paints[0].brandCode);
    await page.getByTestId('code-submit').click();

    const result = page.getByTestId('scan-result');
    await expect(result).toContainText(paints[0].name);
    await expect(result.getByTestId('exact-badge')).toBeVisible();
    const saved = page.waitForResponse((r) => r.url().includes(`/users/me/inventory/${paints[0].id}`) && r.ok());
    await result.getByTestId('add-to-existences').click();
    await saved;
    await expect(result.getByTestId('add-to-existences')).toBeDisabled();
  });

  test('a code nobody has says so', async ({ page, signInAs }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    await signInAs();
    await page.goto('/en/match');
    await page.getByTestId('mode-scan').click();
    await page.getByTestId('brand-select').click();
    await page.getByRole('option', { name: 'Vallejo' }).click();
    await page.getByTestId('code-input').fill('NOPE-0000');
    await page.getByTestId('code-submit').click();
    await expect(page.getByTestId('scan-none')).toBeVisible();
  });
});
