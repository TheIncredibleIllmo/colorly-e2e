import { defineConfig, devices } from '@playwright/test';
import { CAMERA_VIDEO } from './tests/support/camera';

// Browser tests against a running web app and a running API. See docs/running-the-tests.md.
// The API must have E2E__SigningKey set to the same value as E2E_SIGNING_KEY here (Development only).
const signingKey = process.env.E2E_SIGNING_KEY;
if (!signingKey) throw new Error('Set E2E_SIGNING_KEY (at least 32 characters) to the same value as the API\'s E2E__SigningKey. See docs/running-the-tests.md.');

// Local addresses only: the test sign-in never runs on Azure.
const baseURL = process.env.BASE_URL ?? 'http://localhost:3000'; // the API's CORS allows this origin
const apiUrl = process.env.API_URL ?? 'http://localhost:15180';
const webDir = process.env.COLORLY_WEB_DIR; // set: start the web app's dev server from this folder

export default defineConfig({
  testDir: './tests',
  expect: { timeout: 10_000 }, // the dev server compiles a page the first time it is opened
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The dev server compiles each page on first visit, so many workers at once make sign-out and the camera flaky: two is steady.
  workers: 2,
  // After a run that passed, the cleanup reporter removes the test data from the local database (docs/running-the-tests.md).
  reporter: [['list'], ['html', { open: 'never' }], ['./tests/support/cleanup-reporter.ts']],
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'phone',
      // A fake camera: Chromium serves a flat-color video file instead of a real device, and says yes to the permission.
      use: {
        ...devices['Pixel 7'],
        permissions: ['camera'],
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${CAMERA_VIDEO}`],
        },
      },
    },
  ],
  webServer: webDir
    ? {
        command: `npm run dev -- --port ${new URL(baseURL).port || 3000}`,
        cwd: webDir,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          E2E_SIGNING_KEY: signingKey,
          // Everything the app reads from the environment is set here, so the web app's .env.local (a real sign-in, a profile
          // link) can never change a test: process variables win over .env.local, and the test sign-in replaces Entra.
          ENTRA_CLIENT_ID: '',
          ENTRA_CLIENT_SECRET: '',
          ENTRA_TENANT_ID: '',
          ENTRA_API_SCOPE: '',
          NEXT_PUBLIC_ENTRA_PROFILE_URL: '',
          NEXT_PUBLIC_APP_URL: baseURL,
          AUTH_SECRET: process.env.AUTH_SECRET ?? 'e2e-only-auth-secret-not-used-anywhere-else',
          AUTH_URL: baseURL,
          NEXT_PUBLIC_API_URL: apiUrl,
        },
      }
    : undefined,
});
