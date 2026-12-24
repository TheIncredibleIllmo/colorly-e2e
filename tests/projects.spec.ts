import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createPaint, createProject, createRecipe, deletePaintsAsAdmin } from './support/api';

/** Next keeps previous screens alive but hidden, so only the visible test id counts. */
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);

/** Adds a paint to a project step via its picker and waits for the picker to close. */
async function addPaintToStep(step: Locator, paint: { name: string }) {
  if ((await step.getByTestId('picker-search').count()) === 0) {
    await step.getByTestId('add-step-paint').click();
  }
  await step.getByTestId('picker-search').fill(paint.name);
  await step.getByTestId('picker-option').filter({ hasText: paint.name }).first().click();
  await expect(step.getByTestId('picker-search')).toHaveCount(0);
}

test.describe('projects, recipe pictures and admin activity', () => {
  test('the Recipes and Projects switch goes both ways while keeping the Recipes tab highlighted', async ({ page, signInAs, isMobile }) => {
    await signInAs();
    await page.goto('/en/recipes');

    const recipesTab = byId(page, isMobile ? 'nav-recipes-tab' : 'nav-recipes');
    await expect(byId(page, 'switch-recipes')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-projects')).not.toHaveAttribute('aria-current', 'page');
    await expect(recipesTab).toHaveAttribute('aria-current', 'page');

    await byId(page, 'switch-projects').click();
    await expect(page).toHaveURL(/\/en\/projects$/);
    await expect(byId(page, 'projects-view')).toBeVisible();
    await expect(byId(page, 'switch-projects')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-recipes')).not.toHaveAttribute('aria-current', 'page');
    await expect(recipesTab).toHaveAttribute('aria-current', 'page');

    await byId(page, 'switch-recipes').click();
    await expect(page).toHaveURL(/\/en\/recipes$/);
    await expect(byId(page, 'recipes-view')).toBeVisible();
    await expect(byId(page, 'switch-recipes')).toHaveAttribute('aria-current', 'page');
    await expect(byId(page, 'switch-projects')).not.toHaveAttribute('aria-current', 'page');
    await expect(recipesTab).toHaveAttribute('aria-current', 'page');
  });

  test('create a project with paint, recipe and note steps, move a step up, and see the new order in detail', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const recipeName = `Warm Flesh ${Date.now().toString(36)}`;
    await createRecipe(request, person.userId, {
      name: recipeName,
      ingredients: [{ paintId: paints[0].id, ratio: 1, order: 0 }],
    });

    await page.goto('/en/projects/new');
    await byId(page, 'project-name').fill('Space Marine');

    await byId(page, 'add-step').click();
    await byId(page, 'add-step').click();
    await byId(page, 'add-step').click();
    const rows = byId(page, 'project-step-row');
    await expect(rows).toHaveCount(3);

    // Step 1: pick a paint through the picker.
    await rows.nth(0).getByTestId('step-source-paints').click();
    await rows.nth(0).getByTestId('picker-search').fill(paints[0].name);
    await rows.nth(0).getByTestId('picker-option').filter({ hasText: paints[0].name }).first().click();
    await expect(rows.nth(0).getByTestId('step-selected-paint')).toContainText(paints[0].name);

    // Step 2: choose one of the painter's own recipes.
    await rows.nth(1).getByTestId('step-source-recipe').click();
    await rows.nth(1).getByTestId('step-recipe-select').click();
    await page.getByRole('option', { name: recipeName }).click();
    await expect(rows.nth(1).getByTestId('step-recipe-select')).toContainText(recipeName);

    // Step 3: paint with a note (every step needs at least one paint or a recipe).
    await rows.nth(2).getByTestId('picker-search').fill(paints[1].name);
    await rows.nth(2).getByTestId('picker-option').filter({ hasText: paints[1].name }).first().click();
    await expect(rows.nth(2).getByTestId('step-selected-paint')).toContainText(paints[1].name);
    await rows.nth(2).getByTestId('step-note').fill('Apply matte varnish');

    // Move the recipe step above the paint step.
    await rows.nth(1).getByTestId('move-step-up').click();
    await expect(rows.nth(0).getByTestId('step-recipe-select')).toContainText(recipeName);

    await byId(page, 'save-project').click();
    await expect(page).toHaveURL(/\/en\/projects\/\d+$/);
    await expect(byId(page, 'project-title')).toHaveText('Space Marine');

    const detailSteps = byId(page, 'project-step');
    await expect(detailSteps).toHaveCount(3);
    await expect(detailSteps.nth(0).getByTestId('step-recipe-link')).toHaveText(recipeName);
    await expect(detailSteps.nth(1).getByTestId('step-paint-button')).toContainText(paints[0].name);
    await expect(detailSteps.nth(2).getByTestId('step-paint-button')).toContainText(paints[1].name);
    await expect(detailSteps.nth(2).getByTestId('step-note-text')).toHaveText('Apply matte varnish');
  });

  test('a step holds multiple paints in order, refuses duplicates, and stops at 6 paints', async ({ page, request, signInAs, paints }, testInfo) => {
    await signInAs();

    // Part 1: add 3 paints to a step, verify duplicate refusal, reorder two, remove one, save, and check detail order.
    await page.goto('/en/projects/new');
    await byId(page, 'project-name').fill('Layered Armor');
    await byId(page, 'add-step').click();

    const step = byId(page, 'project-step-row').first();
    await addPaintToStep(step, paints[0]);
    await addPaintToStep(step, paints[1]);
    await addPaintToStep(step, paints[2]);

    const selected = step.getByTestId('step-selected-paint');
    await expect(selected).toHaveCount(3);
    await expect(step.getByTestId('step-paints-count')).toHaveText('3 of 6 paints');

    // Picking a paint already in the step is refused with a clear message.
    await step.getByTestId('add-step-paint').click();
    await step.getByTestId('picker-search').fill(paints[0].name);
    await step.getByTestId('picker-option').filter({ hasText: paints[0].name }).first().click();
    await expect(step.getByTestId('step-paint-duplicate')).toHaveText('That paint is already in this step.');
    await expect(selected).toHaveCount(3);
    await step.getByTestId('cancel-step-paint-picker').click();

    // Reorder: move the 3rd paint above the 2nd ([0, 1, 2] -> [0, 2, 1]), then remove the 1st (-> [2, 1]).
    await selected.nth(2).getByTestId('move-step-paint-up').click();
    await expect(selected.nth(1)).toContainText(paints[2].name);
    await expect(selected.nth(2)).toContainText(paints[1].name);

    await selected.nth(0).getByTestId('remove-step-paint').click();
    await expect(selected).toHaveCount(2);
    await expect(selected.nth(0)).toContainText(paints[2].name);
    await expect(selected.nth(1)).toContainText(paints[1].name);

    await byId(page, 'save-project').click();
    await expect(page).toHaveURL(/\/en\/projects\/\d+$/);
    const detailPaints = byId(page, 'project-step').first().getByTestId('step-paint-button');
    await expect(detailPaints).toHaveCount(2);
    await expect(detailPaints.nth(0)).toContainText(paints[2].name);
    await expect(detailPaints.nth(1)).toContainText(paints[1].name);

    // Part 2: once a step has 6 paints, the picker and add button disappear so a 7th cannot be added.
    const stamp = `${Date.now().toString(36)}${testInfo.workerIndex}`;
    const sixPaints = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        createPaint(request, `Step Max ${index + 1} ${stamp}`, `E2EP6-${stamp}-${index}`, { category: `E2E StepMax ${stamp}` }),
      ),
    );

    await page.goto('/en/projects/new');
    await byId(page, 'add-step').click();
    const maxStep = byId(page, 'project-step-row').first();
    for (const paint of sixPaints) {
      await addPaintToStep(maxStep, paint);
    }

    await expect(maxStep.getByTestId('step-selected-paint')).toHaveCount(6);
    await expect(maxStep.getByTestId('step-paints-count')).toHaveText('6 of 6 paints');
    await expect(maxStep.getByTestId('add-step-paint')).toHaveCount(0);
    await expect(maxStep.getByTestId('paint-picker')).toHaveCount(0);
  });

  test('ticking two steps quickly keeps both ticked after a reload and shows 2 of 3 on the list card', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const projectName = `Quick Ticks ${Date.now().toString(36)}`;
    const project = await createProject(request, person.userId, {
      name: projectName,
      steps: [
        { stage: 'Primer', paintIds: [paints[0].id] },
        { stage: 'Basecoat', paintIds: [paints[1].id] },
        { stage: 'Varnish', paintIds: [paints[2].id], note: 'Final seal' },
      ],
    });

    await page.goto(`/en/projects/${project.id}`);
    const steps = byId(page, 'project-step');
    await expect(steps).toHaveCount(3);

    // Each tick queues its own PUT; wait for both saves before reloading.
    let savedCount = 0;
    const bothSaved = page.waitForResponse((response) => {
      if (response.url().endsWith(`/projects/${project.id}`) && response.request().method() === 'PUT' && response.ok()) {
        savedCount += 1;
        return savedCount === 2;
      }
      return false;
    });

    await steps.nth(0).getByTestId('step-checkbox').click();
    await steps.nth(1).getByTestId('step-checkbox').click();
    await bothSaved;

    await page.reload();
    const reloadedSteps = byId(page, 'project-step');
    await expect(reloadedSteps).toHaveCount(3);
    await expect(reloadedSteps.nth(0).getByTestId('step-checkbox')).toBeChecked();
    await expect(reloadedSteps.nth(1).getByTestId('step-checkbox')).toBeChecked();
    await expect(reloadedSteps.nth(2).getByTestId('step-checkbox')).not.toBeChecked();

    await byId(page, 'back-to-projects').click();
    await expect(page).toHaveURL(/\/en\/projects$/);
    const card = byId(page, 'project-card').filter({ hasText: projectName });
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId('project-steps-summary')).toHaveText('2 of 3 steps done');
  });

  test('edit the name, remove a step, then delete the project with its confirm dialog', async ({ page, request, signInAs, paints }) => {
    const person = await signInAs();
    const project = await createProject(request, person.userId, {
      name: 'Knight',
      steps: [
        { stage: 'Primer', paintIds: [paints[0].id] },
        { stage: 'Basecoat', paintIds: [paints[1].id], note: 'Drop this step' },
      ],
    });

    await page.goto(`/en/projects/${project.id}`);
    await expect(byId(page, 'project-title')).toHaveText('Knight');
    await expect(byId(page, 'project-step')).toHaveCount(2);

    await byId(page, 'edit-project').click();
    await expect(page).toHaveURL(new RegExp(`/en/projects/${project.id}/edit$`));
    await expect(byId(page, 'project-name')).toHaveValue('Knight');

    await byId(page, 'project-name').fill('Imperial Knight');
    await byId(page, 'project-step-row').nth(1).getByTestId('remove-step').click();
    await expect(byId(page, 'project-step-row')).toHaveCount(1);
    await byId(page, 'save-project').click();

    await expect(page).toHaveURL(new RegExp(`/en/projects/${project.id}$`));
    await expect(byId(page, 'project-title')).toHaveText('Imperial Knight');
    await expect(byId(page, 'project-step')).toHaveCount(1);
    await expect(byId(page, 'project-step').first().getByTestId('step-paint-button')).toContainText(paints[0].name);

    await byId(page, 'delete-project').click();
    await expect(page.getByRole('alertdialog')).toContainText('Delete “Imperial Knight”?');
    await byId(page, 'confirm-delete').click();

    await expect(page).toHaveURL(/\/en\/projects$/);
    await expect(byId(page, 'project-card')).toHaveCount(0);
    await expect(byId(page, 'projects-empty')).toBeVisible();
  });

  test("someone else's project says that it does not exist", async ({ page, request, signInAs, paints }, testInfo) => {
    const otherUserId = `e2e-other-${Date.now().toString(36)}-${testInfo.workerIndex}`;
    const project = await createProject(request, otherUserId, {
      name: 'Private Project',
      steps: [{ stage: 'Primer', paintIds: [paints[0].id], note: 'Secret step' }],
    });

    await signInAs();
    await page.goto(`/en/projects/${project.id}`);
    await expect(byId(page, 'project-not-found')).toHaveText('This project does not exist.');
  });

  test('Save as picture in a recipe detail downloads a PNG on desktop', async ({ page, request, signInAs, paints }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop');
    const person = await signInAs();
    const recipe = await createRecipe(request, person.userId, {
      name: 'Picture Recipe',
      ingredients: [
        { paintId: paints[0].id, ratio: 0.5, order: 0 },
        { paintId: paints[1].id, ratio: 0.5, order: 1 },
      ],
    });

    await page.goto(`/en/recipes/${recipe.id}`);
    await expect(byId(page, 'recipe-title')).toHaveText('Picture Recipe');
    const saveButton = byId(page, 'save-recipe-picture');
    await expect(saveButton).toHaveText('Save as picture');

    const downloadPromise = page.waitForEvent('download');
    await saveButton.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Picture Recipe.png');
    expect(await download.failure()).toBeNull();
  });

  test('Admin Activity shows a Deleted paints row with Done for the Admin who deleted a paint', async ({ page, request, signInAs, isMobile }, testInfo) => {
    const admin = await signInAs({ role: 'Admin' });
    const stamp = `${Date.now().toString(36)}${testInfo.workerIndex}`;
    const paint = await createPaint(request, `Activity Paint ${stamp}`, `E2EA-${stamp}`);
    await deletePaintsAsAdmin(request, [paint.id], admin.userId);

    await page.goto('/en/admin');
    await expect(byId(page, 'admin-view')).toBeVisible();
    await byId(page, 'tab-activity').click();
    await expect(byId(page, 'activity-tab')).toBeVisible();

    // Cards render on phones and a table from md up; look for this Admin's row, not a fixed position.
    const row = byId(page, isMobile ? 'activity-card' : 'activity-row')
      .filter({ hasText: 'Deleted paints' })
      .filter({ hasText: admin.userId });
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId(isMobile ? 'activity-who' : 'activity-row-who')).toHaveText(admin.userId);
    await expect(row.getByTestId(isMobile ? 'activity-outcome' : 'activity-row-outcome')).toHaveText('Done');
  });
});
