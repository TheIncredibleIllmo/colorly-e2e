import type { BrowserContext } from '@playwright/test';

export type Person = { userId: string; role?: 'Admin'; /** Show the first-visit tour (off by default: its overlay would block every other test). */ showTour?: boolean };

/**
 * Signs a person in without the Microsoft page: posts to the web app's test sign-in provider (src/lib/auth.ts), which
 * is only there when E2E_SIGNING_KEY is set. The session cookie lands in the context, so the next page load is signed in.
 */
export async function signIn(context: BrowserContext, person: Person): Promise<void> {
  const csrf = (await (await context.request.get('/api/auth/csrf')).json()) as { csrfToken: string };
  const response = await context.request.post('/api/auth/callback/e2e', {
    form: { csrfToken: csrf.csrfToken, userId: person.userId, name: person.userId, role: person.role ?? '', json: 'true' },
  });
  if (!response.ok()) throw new Error(`Test sign-in failed: ${response.status()} ${await response.text()}`);
  if (!person.showTour) {
    // The tour's "seen" flag lives in localStorage (src/features/onboarding): set it before any page script runs.
    await context.addInitScript(() => localStorage.setItem('colorlyb:onboarding', JSON.stringify({ state: { hasCompletedTour: true }, version: 0 })));
  }
}
