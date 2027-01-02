import { type ExtraRoute, type ExtraRoutes, prepareExtraRoutes } from '../../support/extra-routes.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import { acceptsConnections } from '../../support/ports.js';
import { readerHeaders } from '../../support/sessions.js';
import { type DevSystem, NOTHING_LEFT } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

const REFUSAL_TIMEOUT_MS = 120_000;
/** Section 5 of the product description, in the order of its table. The status page has the technical `system`. */
const SECTIONS = [
  'menu',
  'sale_prices',
  'recipes',
  'suppliers',
  'purchase_orders',
  'goods_receipts',
  'stock',
  'sales_and_shifts',
  'cost',
  'employees_and_roles',
  'period_closing',
  'group_structure',
];
const SECTIONS_WITH_LIMITS = ['sale_prices', 'purchase_orders'];
const LEVELS = ['sees', 'proposes', 'decides'];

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

async function withExtraRoutes(
  routes: readonly ExtraRoute[],
  action: (added: ExtraRoutes) => Promise<void>,
): Promise<void> {
  const added = prepareExtraRoutes(routes);
  try {
    await action(added);
  } finally {
    added.remove();
  }
}

/** Ticket 19 wants to know of every route whose data it gives. Said everywhere, so that a refusal is for what is named. */
const PLACE = 'group';
const refused: Record<string, ExtraRoute> = {
  'no declaration at all': { method: 'DELETE' },
  'no section': { method: 'GET', config: { access: { level: 'sees', place: PLACE } } },
  'no level': { method: 'GET', config: { access: { section: 'system', place: PLACE } } },
  'an unknown section': { method: 'GET', config: { access: { section: 'scenario_section', level: 'sees', place: PLACE } } },
  'an unknown level': { method: 'POST', config: { access: { section: 'system', level: 'scenario_level', place: PLACE } } },
  '"decides within" outside of prices and orders': {
    method: 'PUT',
    config: { access: { section: 'stock', level: 'decides_within', place: PLACE } },
  },
  'the word "public" instead of a declaration': { method: 'GET', config: { access: 'public' } },
};
for (const [what, extra] of Object.entries(refused)) {
  test(`the server does not start with a route with ${what}, and the route is named`, async ({ launch }) => {
    allowStarts(1);
    await withExtraRoutes([extra], async (added) => {
      const system = await launch({ preload: added.module });

      const { hasListened } = await watchUntilExit(system);

      expect(hasListened, 'the server must stop before it listens').toBe(false);
      const { exitCode, output } = await system.exited;
      const [path] = added.registeredPaths();
      if (!path) throw new Error(`The server has no route /api/system/status to put a new one next to:\n${output}`);
      expect(exitCode, output).not.toBe(0);
      const naming = output.split('\n').filter((line) => line.includes(path) && line.includes(extra.method));
      expect(naming, output).not.toEqual([]);
      expect(await system.leftovers()).toEqual(NOTHING_LEFT);
    });
  });
}

test('routes of every section of the product with every level that it has work', async ({ launch }) => {
  allowStarts(1);
  const declarations = SECTIONS.flatMap((section) => {
    const levels = SECTIONS_WITH_LIMITS.includes(section) ? [...LEVELS, 'decides_within'] : LEVELS;
    return levels.map((level) => ({ section, level }));
  });
  const routes = declarations.map((access) => ({ method: 'GET', config: { access: { ...access, place: PLACE } } }));
  await withExtraRoutes(routes, async (added) => {
    const system = await launch({ preload: added.module });
    await system.waitUntilReady();

    const paths = added.registeredPaths();
    // A route that says nothing about signing in wants somebody (ticket 18).
    const headers = await readerHeaders(system.statusUrl);
    const answers = await Promise.all(paths.map((path) => fetch(new URL(path, system.statusUrl), { headers })));

    expect(paths).toHaveLength(declarations.length);
    const said = answers.map(({ status }, index) => ({ ...declarations[index], status }));
    // Nobody may change what is calculated: the owner only sees the cost, and from ticket 19 on that is kept to.
    const isBeyondOwner = ({ section, level }: { section?: string; level?: string }) => section === 'cost' && level !== 'sees';
    expect(said.filter((one) => one.status !== 200 && !(one.status === 403 && isBeyondOwner(one)))).toEqual([]);
  });
});
