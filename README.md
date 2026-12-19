# colorlyb-e2e

Browser tests (Playwright) for Colorlyb. They drive [colorlyb-web](https://github.com/TheIncredibleIllmo/colorlyb-web) against [colorlyb-api](https://github.com/TheIncredibleIllmo/colorlyb-api), signing in without Microsoft's page and using a fake camera. Desktop and phone (Pixel 7) projects.

```bash
npm install && npx playwright install chromium
E2E_SIGNING_KEY=<same as the API's E2E__SigningKey> npm test
```

Setup, variables, how sign-in and the camera work, and the rules: [docs/running-the-tests.md](docs/running-the-tests.md). Contributing: [CLAUDE.md](CLAUDE.md).
