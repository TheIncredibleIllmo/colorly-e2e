import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createPaint, createProject } from './support/api';
import { bandsPng, channelGap, randomHex } from './support/picture';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

/** A color no earlier run used: the photo lists the five closest paints, and equal ones from old runs would fill it. */
const LEFT = randomHex();
const RIGHT = '#101010';
/** JPEG and WebP move a flat color by a few steps: more than this means the wrong place was read. */
const COLOR_TOLERANCE = 8;

async function addPhoto(page: Page) {
  await page.getByTestId('project-photo-file').last().setInputFiles({ name: 'model.png', mimeType: 'image/png', buffer: bandsPng([LEFT, RIGHT]) });
  await expect(byId(page, 'project-photo-thumb')).toHaveCount(1, { timeout: 20_000 });
}

/** Presses the photo at a place given from 0 to 1 across the picture, which is centered in its stage. */
async function pressPhoto(page: Page, across: number) {
  const stage = page.getByTestId('photo-color-stage');
  await expect(page.getByTestId('photo-stage-image')).toBeVisible();
  const box = (await stage.boundingBox())!;
  const width = Math.min(box.width, box.height * 1.5); // the picture is 3:2
  await stage.click({ position: { x: (box.width - width) / 2 + width * across, y: box.height / 2 } });
}

test.describe('photos in a painting project', () => {
  test('add a photo, pick a color, keep its paint, add it to the steps, and delete the photo', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const stamp = Date.now().toString(36);
    const paint = await createPaint(request, `Photo Violet ${stamp}`, `E2E-PH-${stamp}`, { hexCode: LEFT });
    const project = await createProject(request, person.userId, { name: `Bust ${stamp}`, steps: [{ stage: 'Basecoat', paintIds: [paints[0].id] }] });

    await page.goto(`/en/projects/${project.id}`);
    await expect(byId(page, 'project-photos-empty')).toBeVisible();
    await addPhoto(page);

    await byId(page, 'project-photo-thumb').click();
    await expect(page).toHaveURL(/\?photo=\d+$/);
    await expect(page.getByTestId('photo-tap-prompt')).toBeVisible();

    // Each side of the picture gives its own color.
    await pressPhoto(page, 0.75);
    await expect.poll(async () => channelGap(await page.getByTestId('photo-active-hex').innerText(), RIGHT)).toBeLessThanOrEqual(COLOR_TOLERANCE);
    await pressPhoto(page, 0.25);
    await expect.poll(async () => channelGap(await page.getByTestId('photo-active-hex').innerText(), LEFT)).toBeLessThanOrEqual(COLOR_TOLERANCE);

    const row = page.getByTestId('photo-match-row').filter({ hasText: paint.name });
    const saved = page.waitForResponse((response) => response.url().endsWith('/colors') && response.request().method() === 'PUT');
    await row.getByTestId('use-this-paint').click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByTestId('photo-color-row')).toHaveCount(1);
    await expect(page.getByTestId('photo-color-row')).toContainText(paint.name);
    await expect(page.getByTestId('photo-pin')).toHaveCount(1);

    await page.getByTestId('photo-color-add-to-steps').click();
    await page.getByTestId('add-step-stage-Layer').click();
    await page.getByTestId('close-photo-dialog').click();
    await expect(page.getByTestId('project-photo-dialog')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/en/projects/${project.id}$`));
    await expect(byId(page, 'project-step')).toHaveCount(2);
    await expect(byId(page, 'project-step').nth(1)).toContainText(paint.name);

    // Everything was saved, and the list shows the photo.
    await page.reload();
    await expect(byId(page, 'photo-thumb-colors')).toHaveText('1');
    await expect(byId(page, 'project-step')).toHaveCount(2);
    await page.goto('/en/projects');
    await expect(byId(page, 'project-cover-image')).toBeVisible();

    await page.goto(`/en/projects/${project.id}`);
    await byId(page, 'project-photo-thumb').click();
    await page.getByTestId('delete-photo').click();
    await page.getByTestId('confirm-delete-photo').click();
    await expect(page.getByTestId('project-photo-dialog')).toHaveCount(0);
    await expect(byId(page, 'project-photos-empty')).toBeVisible();
  });

  test('Back closes the photo and stays in the project; a paint opened over the photo closes on its own', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const project = await createProject(request, person.userId, { name: 'Knight', steps: [{ stage: 'Basecoat', paintIds: [paints[0].id] }] });
    await page.goto(`/en/projects/${project.id}`);
    await addPhoto(page);

    await byId(page, 'project-photo-thumb').click();
    await pressPhoto(page, 0.25);
    await page.getByTestId('photo-match-paint-name').first().click();
    const paintDialog = page.getByRole('dialog').filter({ has: page.getByTestId('detail-toggles') });
    await expect(paintDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(paintDialog).toHaveCount(0);
    await expect(page.getByTestId('project-photo-dialog')).toBeVisible();

    await page.goBack();
    await expect(page.getByTestId('project-photo-dialog')).toHaveCount(0);
    await expect(byId(page, 'project-detail')).toBeVisible();
    await expect(byId(page, 'project-photo-thumb')).toBeFocused();
  });

  test("on a phone the photo's close button stays below the status bar", async ({ page, request, signInAs, paints }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone');
    const person = await signInAs();
    const project = await createProject(request, person.userId, { name: 'Squire', steps: [{ stage: 'Basecoat', paintIds: [paints[0].id] }] });
    // An iPhone home-screen app runs under its status bar and home indicator: give Chromium the same insets.
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } });
    await page.goto(`/en/projects/${project.id}`);
    await addPhoto(page);
    await byId(page, 'project-photo-thumb').click();

    const close = page.getByTestId('close-photo-dialog');
    await expect(close).toBeVisible();
    expect((await close.boundingBox())!.y).toBeGreaterThanOrEqual(62);
    await close.click();
    await expect(page.getByTestId('project-photo-dialog')).toHaveCount(0);
  });

  test('the arrow keys read the photo and Enter keeps the color', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const project = await createProject(request, person.userId, { name: 'Dragon', steps: [{ stage: 'Basecoat', paintIds: [paints[0].id] }] });
    await page.goto(`/en/projects/${project.id}`);
    await addPhoto(page);
    await byId(page, 'project-photo-thumb').click();

    await pressPhoto(page, 0.6);
    for (let step = 0; step < 4; step++) await page.keyboard.press('Shift+ArrowLeft'); // 5% of the photo each: over to the left side
    await expect.poll(async () => channelGap(await page.getByTestId('photo-active-hex').innerText(), LEFT)).toBeLessThanOrEqual(COLOR_TOLERANCE);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('photo-color-row')).toHaveCount(1);
  });
});
