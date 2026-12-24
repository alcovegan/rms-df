import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lines } from './commands.js';

export interface ExtraRoute {
  readonly method: string;
  /** The `config` of the route, left out if undefined. */
  readonly config?: unknown;
}

export interface ExtraRoutes {
  /** ES module to preload into the processes of the system. */
  readonly module: string;
  /** Full paths of the added routes, empty if no server offered a place for them. */
  registeredPaths(): string[];
  remove(): void;
}

/**
 * Adds more routes to the server of RMS, right before its own `/api/system/status` and on the same Fastify instance,
 * as if a developer had written them there. Fastify announces every new instance on a diagnostics channel, so this
 * needs no agreement about where the server keeps its routes.
 */
export function prepareExtraRoutes(routes: readonly ExtraRoute[]): ExtraRoutes {
  const directory = mkdtempSync(join(tmpdir(), 'rms-scenario-routes-'));
  const module = join(directory, 'extra-routes.mjs');
  const report = join(directory, 'paths.txt');
  writeFileSync(
    module,
    `import { subscribe } from 'node:diagnostics_channel';
import { appendFileSync } from 'node:fs';

subscribe('fastify.initialization', ({ fastify }) => {
  let isAdded = false;
  fastify.addHook('onRoute', function addExtraRoutes(route) {
    if (isAdded || route.url !== '/api/system/status') return;
    isAdded = true;
    const prefix = route.prefix ?? '';
    for (const [index, extra] of ${JSON.stringify(routes)}.entries()) {
      const url = (prefix === '' ? '/api' : '') + '/scenario-probe-' + index;
      appendFileSync(${JSON.stringify(report)}, prefix + url + '\\n');
      this.route({ ...extra, url, handler: async () => ({ probe: index }) });
    }
  });
});
`,
  );
  return {
    module,
    registeredPaths: () => (existsSync(report) ? lines(readFileSync(report, 'utf8')) : []),
    remove: () => rmSync(directory, { recursive: true, force: true }),
  };
}
