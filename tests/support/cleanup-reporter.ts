import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FullResult, Reporter } from '@playwright/test/reporter';
import { API_URL, mintToken } from './api';

const run = promisify(execFile);

export type CleanupPlan =
  | { clean: true; mode: 'script'; script: string }
  | { clean: true; mode: 'api'; url: string }
  | { clean: false; why: string };

/**
 * Whether the data the tests left in the database should be removed now, and how. Only after a run that passed (a
 * failed run keeps its data, so the failure can be looked into), and never when E2E_KEEP_DATA=1.
 * - Against localhost: runs colorly-api/scripts/purge-e2e-data.sh --apply.
 * - Against dev (E2E_TARGET=dev or E2E_CLEANUP_API=1): calls POST /api/v1/admin/e2e/purge as an Admin.
 * - Any other remote host: refuses to clean.
 */
export function planCleanup(status: FullResult['status'], env: NodeJS.ProcessEnv, apiUrl: string, here: string): CleanupPlan {
  if (env.E2E_KEEP_DATA === '1') return { clean: false, why: 'E2E_KEEP_DATA=1: the test data stays in the database.' };
  if (status !== 'passed') return { clean: false, why: `The run did not pass (${status}): the test data stays so the failure can be looked into.` };
  const host = new URL(apiUrl).hostname;
  if (host === 'localhost' || host === '127.0.0.1') {
    const apiDir = env.COLORLY_API_DIR ?? path.resolve(here, '../../../colorly-api');
    const script = path.join(apiDir, 'scripts', 'purge-e2e-data.sh');
    if (!existsSync(script)) return { clean: false, why: `The purge script was not found at ${script}. Set COLORLY_API_DIR to the colorly-api folder, or run it yourself.` };
    return { clean: true, mode: 'script', script };
  }
  if (env.E2E_TARGET === 'dev' || env.E2E_CLEANUP_API === '1') {
    return { clean: true, mode: 'api', url: `${apiUrl.replace(/\/$/, '')}/api/v1/admin/e2e/purge` };
  }
  return { clean: false, why: `API_URL points at ${host}, not at the local API: nothing is cleaned there.` };
}

/**
 * After a passing run, removes the test data from the database (purge script locally, Admin purge endpoint on dev) and
 * rebuilds the search index when configured. A cleaning that fails is reported but never fails the run.
 */
export default class CleanupReporter implements Reporter {
  printsToStdio() {
    return false;
  }

  async onEnd(result: FullResult) {
    const plan = planCleanup(result.status, process.env, API_URL, __dirname);
    if (!plan.clean) return console.log(`[cleanup] ${plan.why}`);

    if (plan.mode === 'script') {
      try {
        const { stdout } = await run('bash', [plan.script, '--apply'], { timeout: 120_000 });
        const removed = stdout.split('\n').map((line) => line.trim()).filter((line) => /^(users|brands|paints|imports|recipes)\s+\d+$/.test(line)).map((line) => line.replace(/\s+/, ': '));
        console.log(`[cleanup] Removed the test data from the database (${removed.join(', ') || 'done'}).`);
      } catch (error) {
        return console.log(`[cleanup] Could not remove the test data: ${(error as Error).message.split('\n')[0]}. Run colorly-api/scripts/purge-e2e-data.sh --apply yourself.`);
      }
    } else {
      try {
        const response = await fetch(plan.url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${await mintToken('e2e-cleanup', 'Admin')}` },
        });
        if (!response.ok) {
          return console.log(`[cleanup] Could not purge remote test data (${response.status} from ${plan.url}).`);
        }
        const counts = (await response.json()) as { users: number; brands: number; paints: number; imports: number; recipes: number };
        console.log(`[cleanup] Removed the test data via API (users: ${counts.users}, brands: ${counts.brands}, paints: ${counts.paints}, imports: ${counts.imports}, recipes: ${counts.recipes}).`);
      } catch (error) {
        return console.log(`[cleanup] Could not purge remote test data: ${(error as Error).message.split('\n')[0]}.`);
      }
    }

    try {
      const response = await fetch(`${API_URL}/api/v1/admin/search/reindex`, { method: 'POST', headers: { Authorization: `Bearer ${await mintToken('e2e-cleanup', 'Admin')}` } });
      if (response.ok) {
        console.log('[cleanup] Rebuilt the search index.');
      } else if (response.status === 503) {
        console.log('[cleanup] Search engine is not configured; skipped reindex.');
      } else {
        console.log(`[cleanup] The search index was not rebuilt (${response.status}); use Admin > Import > Rebuild search index.`);
      }
    } catch {
      console.log('[cleanup] The search index was not rebuilt (the API did not answer); use Admin > Import > Rebuild search index.');
    }
  }
}
