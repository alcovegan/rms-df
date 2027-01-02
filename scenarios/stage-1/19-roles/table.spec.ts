import { randomUUID } from 'node:crypto';

import { Access } from '../../support/access.js';
import { readTables } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { EVERY_ROLE, forGroup, hireWithRole, type Level, NOT_ALLOWED, ORDERING_LEVEL, OWNER_ONLY, reachesInTable, type RoleName, type Section, answerOf, ROLE_TITLES } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';

/** S47: every operation that the server describes, as each of the eight roles for the whole group, against the table of the spec. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

type Need =
  /** Without signing in, and about whether the system works. */
  | 'open'
  /** For everybody who is signed in. */
  | 'everybody'
  | 'owner'
  /** One of the sections is enough. */
  | { readonly level: Level; readonly sections: readonly Section[] };

const sees = (...sections: Section[]): Need => ({ level: 'sees', sections });
const decides = (...sections: Section[]): Need => ({ level: 'decides', sections });
const STRUCTURE_PARTS = ['cities', 'brands', 'legal-entities', 'venues', 'warehouses'];

/** Whoever adds an address has to say here who may use it, otherwise the first scenario fails. */
const ADDRESSES: Readonly<Record<string, Need>> = {
  'GET /api/system/status': 'open',
  'GET /api/system/version': 'open',
  'GET /api/session': 'open',
  'POST /api/session': 'open',
  'DELETE /api/session': 'open',
  'POST /api/invitations/look': 'open',
  'POST /api/invitations/accept': 'open',
  'GET /api/clock': 'everybody',
  'GET /api/morning': sees('cost'),
  'GET /api/venues/{id}/days/{day}': sees('cost'),
  'GET /api/venues/{id}/days/{day}/sales': sees('cost'),
  'GET /api/to-deal-with': sees('cost'),
  'POST /api/food-cost-targets': decides('group_structure'),
  'GET /api/shifts': sees('sales_and_shifts'),
  'GET /api/shifts/{id}': sees('sales_and_shifts'),
  'GET /api/dishes': sees('menu'),
  'GET /api/preparations': sees('recipes'),
  'POST /api/recipes': decides('recipes'),
  'GET /api/suppliers': sees('suppliers'),
  'POST /api/agreed-prices': decides('suppliers'),
  'GET /api/purchase-orders': sees('purchase_orders'),
  'GET /api/purchase-orders/{id}': sees('purchase_orders'),
  'POST /api/purchase-orders': { level: ORDERING_LEVEL, sections: ['purchase_orders'] },
  'GET /api/off-agreement-receipts': sees('goods_receipts'),
  'GET /api/warehouses/{id}/counted-items': sees('goods_receipts'),
  'POST /api/goods-receipts': decides('goods_receipts'),
  'POST /api/goods-receipts/{id}/corrections': decides('goods_receipts'),
  'GET /api/warehouses': sees('stock', 'goods_receipts', 'purchase_orders'),
  'GET /api/stock-items': sees('stock', 'goods_receipts', 'purchase_orders', 'suppliers', 'recipes'),
  'GET /api/documents/{id}': sees('goods_receipts', 'stock'),
  'GET /api/warehouses/{id}/stock': sees('stock'),
  'GET /api/warehouses/{id}/count-sheet': sees('stock'),
  'GET /api/stock-counts/{id}': sees('stock'),
  'POST /api/stock-counts': decides('stock'),
  'POST /api/stocktakes': decides('stock'),
  'POST /api/stocktakes/{id}/corrections': decides('stock'),
  'POST /api/cookings': decides('stock'),
  'GET /api/shortages': sees('stock'),
  'POST /api/shortage-reviews': decides('stock'),
  'POST /api/price-rise-reviews': decides('suppliers'),
  'GET /api/audit-log': sees('stock'),
  'GET /api/structure': sees('group_structure'),
  ...Object.fromEntries(STRUCTURE_PARTS.flatMap((part) => [[`POST /api/${part}`, decides('group_structure')], [`PUT /api/${part}/{id}`, decides('group_structure')]])),
  'GET /api/users': sees('employees_and_roles'),
  'POST /api/users': 'owner',
  'PUT /api/users/{id}': 'owner',
  'POST /api/users/{id}/invitations': 'owner',
};

async function described(access: Access): Promise<string[]> {
  const description = await access.call('GET', '/api/openapi.json');
  expect(description.status).toBe(200);
  return Object.entries(mappingOf(mappingOf(description.body)['paths'])).flatMap(([path, methods]) =>
    Object.keys(mappingOf(methods))
      .filter((method) => ['get', 'post', 'put', 'patch', 'delete'].includes(method))
      .map((method) => `${method.toUpperCase()} ${path.replaceAll(/:([A-Za-z]+)/g, '{$1}')}`),
  );
}

const addressFor = (path: string) => path.replace('{day}', '2026-01-05').replaceAll(/\{[^}]+\}/g, () => randomUUID());

function isAllowed(role: RoleName, need: Exclude<Need, 'open'>): boolean {
  if (need === 'everybody') return true;
  if (need === 'owner') return role === 'owner';
  return need.sections.some((section) => reachesInTable(role, section, need.level));
}

test('every operation that the server describes has its place in the table of this scenario', async ({ stock }) => {
  const all = await described(new Access(stock.system));
  expect(all.toSorted()).toEqual(Object.keys(ADDRESSES).toSorted());
});

for (const role of EVERY_ROLE) {
  test(`«${ROLE_TITLES[role]}»: 403 exactly where the table says so, and nothing is recorded`, async ({ stock }) => {
    const access = new Access(stock.system);
    // The owner has no role of their own: they are who the command has made one.
    const person = await hireWithRole(access, role === 'owner' ? null : forGroup(role));
    if (role === 'owner') await access.makeOwner(person.id);
    const all = await described(access);
    const before = JSON.stringify(Object.entries(readTables(access.container)).filter(([name]) => !name.endsWith('.till_exchange')));
    for (const operation of all) {
      const need = ADDRESSES[operation] ?? 'open';
      if (need === 'open') continue;
      const [method = '', path = ''] = operation.split(' ');
      // An empty body: who may not is refused before it is looked at, and who may records nothing with it.
      const reply = await access.call(method, addressFor(path), { token: person.token, ...(method === 'GET' ? {} : { body: {} }) });
      if (isAllowed(role, need)) {
        expect.soft([401, 403].includes(reply.status) || reply.status >= 500, `${operation} is open, got ${reply.status}: ${reply.text}`).toBe(false);
      } else {
        expect.soft(answerOf(reply), `${operation} is closed`).toEqual(need === 'owner' ? OWNER_ONLY : NOT_ALLOWED);
      }
    }
    const after = JSON.stringify(Object.entries(readTables(access.container)).filter(([name]) => !name.endsWith('.till_exchange')));
    expect(after).toBe(before);
  });
}

test('without any role everything but the clock is closed, and addresses for owners go on saying so', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await hireWithRole(access, null);
  for (const operation of await described(access)) {
    const need = ADDRESSES[operation] ?? 'open';
    if (need === 'open') continue;
    const [method = '', path = ''] = operation.split(' ');
    const reply = await access.call(method, addressFor(path), { token: person.token, ...(method === 'GET' ? {} : { body: {} }) });
    if (need === 'everybody') expect.soft(reply.status, operation).toBe(200);
    else expect.soft(answerOf(reply), operation).toEqual(need === 'owner' ? OWNER_ONLY : NOT_ALLOWED);
  }
});
