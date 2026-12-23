# Running the tests

The tests in `tests/` drive a real browser against the real web app and the real API. They cover journeys: sign in, put a paint in Favorites, count the pots in Existences, and so on. Anything that fits in one component is a Vitest test in [colorly-web](https://github.com/TheIncredibleIllmo/colorly-web). The overall plan is in [testing-strategy.md](https://github.com/TheIncredibleIllmo/colorly-api/blob/main/docs/testing/testing-strategy.md).

## Run them locally

1. Start the API with the test key (in `colorly-api`): `E2E__SigningKey=<at least 32 characters> dotnet run --project Colorly.AppHost` (Docker needed).
2. Start the web app (in `colorly-web`, after `cp .env.example .env.local`) with the same key: `E2E_SIGNING_KEY=<same value> npm run dev`. Or let Playwright do it: set `COLORLY_WEB_DIR=../colorly-web` below and it starts (and stops) the dev server itself.
3. In this repo: `npm install`, `npx playwright install chromium`, then `E2E_SIGNING_KEY=<same value> npm test`.

| Variable | Default | Meaning |
|---|---|---|
| `E2E_SIGNING_KEY` | none, required | Same value as the API's `E2E__SigningKey` and the web app's `E2E_SIGNING_KEY` |
| `E2E_TARGET` | `local` | Target environment preset: `local` (`localhost:3000` / `localhost:15180`) or `dev` (`app-colorly-e2e-dev-mxc-001` / `app-colorly-api-dev-mxc-001`) |
| `BASE_URL` | from `E2E_TARGET` | Overrides the web app address |
| `API_URL` | from `E2E_TARGET` | Overrides the API address (used to seed test data) |
| `COLORLY_WEB_DIR` | not set | The colorly-web folder; used only when `E2E_TARGET=local` so Playwright starts its dev server |

`npm run test:ui` opens Playwright's UI. A failed test keeps a screenshot and a trace in `test-results/` (`npx playwright show-trace <file>`). The HTML report is in `playwright-report/`. Every test runs twice: the `desktop` project and the `phone` project (a Pixel 7 screen).

## The pipelines

- **`colorly-e2e-ci`** (`azure-pipelines/ci.yml`) runs on every pull request into `main`: install, type check, and `playwright test --list`, which compiles every test. It does not run them. The check is required by the `protect-main` ruleset on GitHub.
- **`colorly-api-cd` and `colorly-web-cd`** run the whole suite **before anything is deployed**, with `azure-pipelines/templates/local-e2e.yml` from this repo: it starts the AppHost and the web app on the build agent, so the tests run against the commit being released (with the other repo at `main`). A failure stops the deploy. A change to the tests takes effect at the next CD run, so a broken test on `main` blocks deployments: run new tests locally first.

The `dev` target (`E2E_TARGET=dev`) still exists for running the suite by hand against the deployed test web app; no pipeline uses it.

## Signing in without Microsoft

Entra's sign-in page asks for a real account and a code, and Microsoft may block automated sign-in, so a browser test cannot use it. Instead both sides have a test mode, switched on by the **same secret key**:

- **API** (`E2E:SigningKey`, Development only): accepts tokens signed with the key. See [authentication-strategy.md](https://github.com/TheIncredibleIllmo/colorly-api/blob/main/docs/auth/authentication-strategy.md#signing-in-from-browser-tests-playwright).
- **Web** (`E2E_SIGNING_KEY`): `src/lib/auth.ts` (in colorly-web) swaps Entra for a "credentials" provider and mints the access token itself (the claims an Entra token has: `oid`, `scp`, `roles`). The app refuses to start if both this key and `ENTRA_CLIENT_ID` are set.

A test calls `signInAs()` (`tests/fixtures.ts`), which posts to that provider and keeps the session cookie in the browser. Each test gets a brand-new user, so tests never share favorites or Existences. `signInAs({ role: 'Admin' })` makes an Admin.

What this does not test: the Microsoft-hosted page itself and the redirect to it. Check those by hand when the tenant branding or the app registration changes.

## Test data

Paints are created once per worker through the API as an Admin (`seedPaints` in `tests/support/api.ts`), with names and a brand category unique to the run, so repeated runs on the same database never collide. Tests list that category instead of searching, because the search is typo tolerant and would match more than one paint. Test data is cleaned up automatically (see below). Until then the paints stay in the local database, and so do the test users, the brands named `E2E Brand …` (made by the brand-page and No-color tests through `seedBrand`) and the imports: `scripts/purge-e2e-data.sh` in [colorly-api](https://github.com/TheIncredibleIllmo/colorly-api/blob/main/scripts/purge-e2e-data.sh) removes them all from the local database (a dry run by default; `--apply` deletes), see [database-seeding](https://github.com/TheIncredibleIllmo/colorly-api/blob/main/docs/workflows/database-seeding.md#cleaning-up-after-the-browser-tests).

## The camera

The `phone` project starts Chromium with `--use-fake-device-for-media-stream`, `--use-fake-ui-for-media-stream` (no permission prompt) and `--use-file-for-fake-video-capture=tests/fixtures/camera.y4m`, and grants the camera permission. The browser then serves that video file as the rear camera: a flat color (`CAMERA_RGB` in `tests/support/camera.ts`), so a capture always reads the same color. The Match test seeds a paint in exactly that color and expects a "Camera Target" paint at the top of the matches with a confidence of at least 90%.

To use another color run `node tests/support/make-camera-video.mjs R G B` and change `CAMERA_RGB` and `CAMERA_HEX` to match.

This proves that the page asks for the camera, shows the stream, reads the guide box and sends the right color. It does not prove that real phone cameras behave (auto white balance, glare, a rear camera choice): test those by hand on a device. A desktop run checks that Match shows the hand-off and never asks for the camera.

## Rules

- Find things by role, label or `data-testid`, never by CSS class.
- Wait for the API's answer (`page.waitForResponse`) before leaving a page that just saved something, or the browser cancels the call.
- No fixed sleeps. Assertions retry on their own.
- English locale (`/en/...`) unless the test is about Spanish.
- Next keeps the screens you came from alive but hidden, so a `data-testid` can match twice: in a test, look only at the visible one (`[data-testid="x"]:visible`).
- A second person in a test gets their own browser context (`browser.newContext()` and `signIn`), never a cleared cookie in the same one: a request still in flight can write the old cookie back.
- Workers are set to 2 in `playwright.config.ts`. The dev server compiles each page on first visit, and with more workers the sign-out and camera tests become flaky. Against a built app (`npm run build && npm start`) more workers are fine.
- Not covered locally: changing a person's role (the API also writes it to Entra) and the real Microsoft sign-in page.
- The tests find things by the `data-testid`s of colorly-web: change a test id there and the test here together (two pull requests, web first).

## Contributing

Work on a feature branch and open a pull request; `main` is protected (`protect-main` ruleset: pull request, squash merge, linear history, and the `colorly-e2e-ci` check once it is required). A test that fails only on the phone project usually means a layout that is hidden or covered at that width: run `npx playwright test --project=phone <file>` and open the trace.

## Cleaning the database after a run

When a run **passes**, `tests/support/cleanup-reporter.ts` (a Playwright reporter) runs `scripts/purge-e2e-data.sh --apply` from colorly-api and then calls `POST /api/v1/admin/search/reindex` so the search forgets the purged paints, so test data does not make the local database grow. It does not clean:

- after a run that failed, timed out or was interrupted: the data stays so the failure can be looked into (run the purge script yourself when done);
- when `E2E_KEEP_DATA=1`;
- when `API_URL` is not `localhost` or `127.0.0.1`: the script only works on the AppHost's local SQL Server container, and nothing is ever purged elsewhere.

The script is found at `../colorly-api`; set `COLORLY_API_DIR` if the folder is elsewhere. A cleanup that fails is reported in the run's output and never fails the run. In the CD pipelines the database is thrown away with the agent, so they set `E2E_KEEP_DATA=1`. The decision logic is tested in `tests/cleanup-plan.spec.ts`.

Do not pass `--reporter=...` on the command line: it replaces the reporters in `playwright.config.ts`, the cleanup one included. One test user, `e2e-cleanup`, is left on purpose: the reindex call is made as that Admin, and the same id is reused every run, so it does not grow.

## Your own `.env.local` does not matter

The tests never depend on the web app's `.env.local` (the only file that is not in git). When Playwright starts the web app (`COLORLY_WEB_DIR`), it sets every variable the app reads, and blanks the Entra ones, so a real sign-in or a profile link in `.env.local` changes nothing. The one thing it cannot override is a dev server you already started: Playwright reuses a server found on the port, and one started with a real Entra sign-in refuses the test sign-in. Stop it, or start it with `E2E_SIGNING_KEY` set (the app then refuses to start if `ENTRA_CLIENT_ID` is also set, so blank it for that command: `ENTRA_CLIENT_ID= E2E_SIGNING_KEY=... npm run dev`).

The search rebuild is limited to one every 5 minutes. Two runs closer than that purge the data both times, but the second leaves the search index stale, and the run's output says so (`429`): rebuild it from Admin > Import > Rebuild search index.

## Real pot photos (`testPhotos/`)

Put photos of real pots in `testPhotos/` to check that Document Intelligence reads the brand code through the noise of a real label (other text, colors, a hand or a screen in the picture). The folder is **ignored by git**: this repo is public, and a photo can show a room, a screen or a person.

The photos are read by the API's smoke test, not by Playwright, against the real Azure resource (it needs `az login` and the endpoint from `DocumentIntelligence:Endpoint`):

```bash
cd ../colorly-api
COLORLY_DOCINT_ENDPOINT=<the endpoint> \
COLORLY_DOCINT_PHOTO=../colorly-e2e/testPhotos/<photo>.jpeg \
COLORLY_DOCINT_CODE=<the code printed on that pot, for example 70.597> \
  dotnet test --project tests/Colorly.Api.IntegrationTests --filter-method '*real_reader*'
```

A failure lists every line the reader found, so you can see what it read instead of the code.
