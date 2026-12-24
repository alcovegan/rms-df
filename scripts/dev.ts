/**
 * Script: start the whole system for development, "pnpm dev".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: starts scripts/dev/supervisor.ts, passes Ctrl+C on to it and waits until it has stopped everything.
 * Why two processes: see the header of the supervisor. The pipe to its stdin tells it when this process is killed.
 * When to use: development and scenarios. When not to use: on a server, see the ticket about staging.
 * Inputs: environment variables or .env, all are listed in .env.example.
 * Side effects, safety, idempotency: see the supervisor.
 *
 * Usage:
 *   pnpm dev
 *   PORT=24810 WEB_PORT=24811 DATABASE_PORT=24812 COMPOSE_PROJECT_NAME=rms-second pnpm dev
 *
 * Related: scripts/README.md, README.md
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const supervisor = spawn(process.execPath, [fileURLToPath(new URL('dev/supervisor.ts', import.meta.url))], {
  detached: true,
  stdio: ['pipe', 'inherit', 'inherit'],
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => supervisor.kill(signal));
}
// Not process.exit(): it opens the terminal, which hangs forever if the terminal is already closed.
supervisor.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
