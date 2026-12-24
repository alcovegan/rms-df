import { type ExtraRoute, prepareExtraRoute } from '../../support/extra-route.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import { acceptsConnections } from '../../support/ports.js';
import { type DevSystem, NOTHING_LEFT } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

const REFUSAL_TIMEOUT_MS = 120_000;

test.describe.configure({ mode: 'default' });

/** Waits for the end of `pnpm dev` and tells whether the server has listened at any moment. */
async function watchUntilExit(system: DevSystem): Promise<{ hasListened: boolean }> {
  let hasListened = false;
  await waitFor('"pnpm dev" refuses the route and ends', REFUSAL_TIMEOUT_MS, async () => {
    hasListened ||= await acceptsConnections(system.ports.server, '127.0.0.1');
    if (hasListened) return true;
    return system.hasExited ? true : undefined;
  });
  return { hasListened };
}

async function withExtraRoute(
  method: string,
  config: unknown,
  action: (route: ExtraRoute) => Promise<void>,
): Promise<void> {
  const route = prepareExtraRoute(method, config);
  try {
    await action(route);
  } finally {
    route.remove();
  }
}

const refused: Record<string, { method: string; config: unknown }> = {
  'no declaration at all': { method: 'DELETE', config: undefined },
  'no section': { method: 'GET', config: { access: { level: 'sees' } } },
  'no level': { method: 'GET', config: { access: { section: 'system' } } },
  'an unknown section': { method: 'GET', config: { access: { section: 'scenario_section', level: 'sees' } } },
  'an unknown level': { method: 'POST', config: { access: { section: 'system', level: 'scenario_level' } } },
  '"decides within" outside of prices and orders': {
    method: 'PUT',
    config: { access: { section: 'system', level: 'decides_within' } },
  },
  'the word "public" instead of a declaration': { method: 'GET', config: { access: 'public' } },
};
for (const [what, { method, config }] of Object.entries(refused)) {
  test(`the server does not start with a route with ${what}, and the route is named`, async ({ launch }) => {
    allowStarts(1);
    await withExtraRoute(method, config, async (route) => {
      const system = await launch({ preload: route.module });

      const { hasListened } = await watchUntilExit(system);

      expect(hasListened, 'the server must stop before it listens').toBe(false);
      const { exitCode, output } = await system.exited;
      const registered = route.registered();
      if (!registered) throw new Error(`The server has no route /api/system/status to put a new one next to:\n${output}`);
      expect(exitCode, output).not.toBe(0);
      const naming = output.split('\n').filter((line) => line.includes(registered.path) && line.includes(method));
      expect(naming, output).not.toEqual([]);
      expect(await system.leftovers()).toEqual(NOTHING_LEFT);
    });
  });
}

for (const level of ['sees', 'proposes', 'decides']) {
  test(`a route with section "system" and level "${level}" works`, async ({ launch }) => {
    allowStarts(1);
    await withExtraRoute('GET', { access: { section: 'system', level } }, async (route) => {
      const system = await launch({ preload: route.module });
      await system.waitUntilReady();

      const response = await fetch(new URL(route.registered()?.path ?? '/', system.statusUrl));

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ probe: true });
    });
  });
}
