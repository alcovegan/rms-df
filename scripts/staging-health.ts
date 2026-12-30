/**
 * Script: is staging healthy, and is it this version.
 *
 * Created: 2026-12-30
 * Status: active
 *
 * Purpose: asks the web part of staging for the page, the common password, the state of the system and the number of the
 *   version. Only if all of it is right may a new version stay.
 * Context: `deploy/staging/staging.sh` runs it inside the container `web`: only there is an address without a password,
 *   and only the image has a program that can ask.
 * When to use: by hand it is not needed, "staging.sh status" says the same.
 * When not to use: outside of that container, nobody answers there.
 * Inputs: the full number of the version that has to work.
 * Outputs: nothing and exit code 0, or one line with the reason and exit code 1.
 * Side effects: none. Safe to repeat. Every question has a time limit.
 *
 * Usage:
 *   node scripts/staging-health.ts <40 digits of the commit>
 *
 * Related: docs/staging.md, deploy/staging/Caddyfile (the two addresses)
 */
import { findStagingProblem } from './staging-answers.ts';

/** The same ports are written in deploy/staging/Caddyfile. */
const ADDRESSES = { closed: 'http://127.0.0.1:8080', open: 'http://127.0.0.1:8081' } as const;

const problem = await findStagingProblem(fetch, ADDRESSES, process.argv[2] ?? '');
if (problem) {
  console.log(problem);
  process.exitCode = 1;
}
