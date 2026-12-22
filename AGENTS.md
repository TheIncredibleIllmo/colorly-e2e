# colorly-e2e

Browser tests (Playwright) for Colorly: they drive the real web app ([colorly-web](https://github.com/TheIncredibleIllmo/colorly-web)) against the real API ([colorly-api](https://github.com/TheIncredibleIllmo/colorly-api)). No application code lives here.

## Commands

```bash
npm install
npx playwright install chromium
E2E_SIGNING_KEY=<same as the API's E2E__SigningKey> npm test   # needs the API and the web app running (docs/running-the-tests.md)
npm run typecheck
npm run list                                                    # lists (and so compiles) every test; what CI runs
```

## Rules

- Prefix names with `colorly-`.
- Work on a feature branch and open a pull request. Never commit or push to `main`.
- Never commit a signing key, token or password; the key comes from `E2E_SIGNING_KEY` only.
- Find things by role, label or `data-testid`, never by CSS class. No fixed sleeps. English locale (`/en/...`) unless the test is about Spanish.
- The test ids come from colorly-web: renaming one there breaks a test here, so change both together.
- Next keeps previous screens alive but hidden: look only at the visible one (`[data-testid="x"]:visible`). A second person in a test gets their own `browser.newContext()` and `signIn`.
- Workers stay at 2 against the dev server (more makes sign-out and the camera flaky).
