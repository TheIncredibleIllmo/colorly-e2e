import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { planCleanup } from './support/cleanup-reporter';

// Logic only, no browser: it runs once, in the desktop project.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
});

const here = path.resolve(__dirname, 'support');
const local = 'http://localhost:15180';

test.describe('when the test data is cleaned from the database', () => {
  let fakeApiDir: string;
  let withScript: NodeJS.ProcessEnv;

  test.beforeAll(() => {
    fakeApiDir = mkdtempSync(path.join(os.tmpdir(), 'colorly-api-'));
    mkdirSync(path.join(fakeApiDir, 'scripts'), { recursive: true });
    writeFileSync(path.join(fakeApiDir, 'scripts', 'purge-e2e-data.sh'), '#!/usr/bin/env bash\n');
    withScript = { COLORLY_API_DIR: fakeApiDir } as NodeJS.ProcessEnv;
  });

  test.afterAll(() => {
    rmSync(fakeApiDir, { recursive: true, force: true });
  });

  test('after a run that passed, against the local API', () => {
    const plan = planCleanup('passed', withScript, local, here);
    expect(plan).toMatchObject({ clean: true, mode: 'script' });
    expect((plan as { script: string }).script).toMatch(/purge-e2e-data\.sh$/);
  });

  test('after a run that passed, against the dev API when E2E_TARGET=dev', () => {
    const plan = planCleanup('passed', { E2E_TARGET: 'dev' } as NodeJS.ProcessEnv, 'https://app-colorly-api-dev-mxc-001.azurewebsites.net', here);
    expect(plan).toEqual({ clean: true, mode: 'api', url: 'https://app-colorly-api-dev-mxc-001.azurewebsites.net/api/v1/admin/e2e/purge' });
  });

  for (const status of ['failed', 'timedout', 'interrupted'] as const) {
    test(`not after a run that ${status}: the data stays to look into the failure`, () => {
      expect(planCleanup(status, withScript, local, here)).toMatchObject({ clean: false });
    });
  }

  test('not when E2E_KEEP_DATA=1', () => {
    expect(planCleanup('passed', { ...withScript, E2E_KEEP_DATA: '1' }, local, here)).toMatchObject({ clean: false, why: expect.stringContaining('E2E_KEEP_DATA') });
  });

  test('never against an API that is not local unless E2E_TARGET=dev', () => {
    expect(planCleanup('passed', withScript, 'https://api.example.com', here)).toMatchObject({ clean: false, why: expect.stringContaining('api.example.com') });
  });

  test('says where to look when the purge script is missing', () => {
    const missing = { COLORLY_API_DIR: '/nonexistent/colorly-api' } as NodeJS.ProcessEnv;
    expect(planCleanup('passed', missing, local, here)).toMatchObject({ clean: false, why: expect.stringContaining('COLORLY_API_DIR') });
  });
});
