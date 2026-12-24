import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ExtraRoute {
  /** ES module to preload into the processes of the system. */
  readonly module: string;
  /** Method and full path of the added route, undefined if no server offered a place for it. */
  registered(): { method: string; path: string } | undefined;
  remove(): void;
}

/**
 * Adds one more route to the server of RMS, right before its own `/api/system/status` and on the same Fastify
 * instance, as if a developer had written it there. Fastify announces every new instance on a diagnostics channel, so
 * this needs no agreement about where the server keeps its routes.
 */
export function prepareExtraRoute(method: string, config: unknown): ExtraRoute {
  const directory = mkdtempSync(join(tmpdir(), 'rms-scenario-route-'));
  const module = join(directory, 'extra-route.mjs');
  const report = join(directory, 'registered.json');
  writeFileSync(
    module,
    `import { subscribe } from 'node:diagnostics_channel';
import { writeFileSync } from 'node:fs';

subscribe('fastify.initialization', ({ fastify }) => {
  let isAdded = false;
  fastify.addHook('onRoute', function addExtraRoute(route) {
    if (isAdded || route.url !== '/api/system/status') return;
    isAdded = true;
    const prefix = route.prefix ?? '';
    const url = prefix === '' ? '/api/scenario-probe' : '/scenario-probe';
    const method = ${JSON.stringify(method)};
    writeFileSync(${JSON.stringify(report)}, JSON.stringify({ method, path: prefix + url }));
    this.route({ method, url, ...${JSON.stringify(config === undefined ? {} : { config })}, handler: async () => ({ probe: true }) });
  });
});
`,
  );
  return {
    module,
    registered: () => (existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : undefined),
    remove: () => rmSync(directory, { recursive: true, force: true }),
  };
}
