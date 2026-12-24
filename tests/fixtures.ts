import { test as base, expect } from '@playwright/test';
import { type SeededPaint, seedPaints } from './support/api';
import { type Person, signIn } from './support/auth';

type Fixtures = { signInAs: (person?: Partial<Person>) => Promise<Person> };
type WorkerFixtures = { seed: { paints: SeededPaint[]; cameraPaint: SeededPaint }; paints: SeededPaint[]; cameraPaint: SeededPaint };

let counter = 0;

export const test = base.extend<Fixtures, WorkerFixtures>({
  // Paints made once per worker, with names unique to this run.
  seed: [
    async ({ playwright }, use, workerInfo) => {
      const request = await playwright.request.newContext();
      const runId = `${Date.now().toString(36)}${workerInfo.workerIndex}`;
      await use(await seedPaints(request, runId));
      await request.dispose();
    },
    { scope: 'worker' },
  ],
  paints: [async ({ seed }, use) => use(seed.paints), { scope: 'worker' }],
  cameraPaint: [async ({ seed }, use) => use(seed.cameraPaint), { scope: 'worker' }],
  // A brand-new person for each test, so tests never see each other's favorites or Existences.
  signInAs: async ({ context }, use, testInfo) => {
    await use(async (person = {}) => {
      const full: Person = { userId: person.userId ?? `e2e-${Date.now().toString(36)}-${testInfo.workerIndex}-${counter++}`, role: person.role, showTour: person.showTour };
      await signIn(context, full);
      return full;
    });
  },
});

export { expect };
