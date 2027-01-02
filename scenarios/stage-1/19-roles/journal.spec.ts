import { Access } from '../../support/access.js';
import { mappingOf } from '../../support/json.js';
import { answerOf, forCities, forVenues, hireWithRole, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { reviewOf, ShortagesApi } from '../../support/shortages-api.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { Founder } from '../../support/structure-system.js';

/** The journal is cut by section and by place, and a page of it is full of what the reader may see. */
test.describe.configure({ mode: 'default', timeout: 240_000 });

type Entry = Readonly<Record<string, unknown>>;

/** Every page until there is nothing older. */
async function wholeJournal(access: Access, token: string): Promise<{ readonly entries: Entry[]; readonly pages: number[] }> {
  const entries: Entry[] = [];
  const pages: number[] = [];
  let before = '';
  for (;;) {
    const reply = await access.call('GET', `/api/audit-log${before}`, { token });
    expect(reply.status, reply.text).toBe(200);
    const page = objectsIn(reply.body, 'entries');
    entries.push(...page);
    pages.push(page.length);
    if (mappingOf(reply.body)['hasOlder'] !== true) return { entries, pages };
    before = `?before=${String(page.at(-1)?.['id'])}`;
  }
}

test('each role reads the entries of the sections that it sees, of its own venues and of what is common', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const accountant = await hireWithRole(access, forCities('accountant', world.a1.city));
  const actionsOf = async (token: string) => new Set((await wholeJournal(access, token)).entries.map(({ action }) => String(action)));
  const ofAccountant = await actionsOf(accountant.token);
  expect([...ofAccountant]).toEqual(expect.arrayContaining(['goods_receipt_recorded', 'stock_count_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'agreed_price_recorded']));
  for (const action of ['recipe_recorded', 'structure_added', 'user_added', 'role_changed']) expect.soft(ofAccountant.has(action), `accountant: ${action}`).toBe(false);
  const ofChef = await actionsOf(world.chef.token);
  expect([...ofChef]).toEqual(expect.arrayContaining(['stock_count_recorded', 'cooking_recorded', 'recipe_recorded', 'agreed_price_recorded']));
  for (const action of ['goods_receipt_recorded', 'purchase_order_recorded', 'structure_added', 'user_added']) expect.soft(ofChef.has(action), `chef: ${action}`).toBe(false);
  expect(answerOf(await access.call('GET', '/api/audit-log', { token: world.buyer.token }))).toEqual(NOT_ALLOWED);
});

test('a review with lines of two venues shows the manager only the line of the own one', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { a1, b1, manager } = world;
  const owner = await access.owner();
  // Read by an owner, whom the helpers choose.
  const shown = await new ShortagesApi(stock.api).shortages();
  const lineOf = (site: typeof a1) => {
    const found = shown.warehouses.flatMap(({ items }) => items).find(({ stockItemId }) => stockItemId === site.item.id);
    if (!found) throw new Error(`There is no shortage of ${site.item.name}`);
    return { countId: found.countId, stockItemId: found.stockItemId, quantity: found.quantity };
  };
  const review = reviewOf([lineOf(a1), lineOf(b1)]);
  const made = await access.call('POST', '/api/shortage-reviews', { token: owner, body: review });
  expect(made.status, made.text).toBe(201);
  const entries = (await wholeJournal(access, manager.token)).entries.filter(({ action }) => action === 'shortage_reviewed');
  const about = JSON.stringify(entries.filter((entry) => JSON.stringify(entry).includes(a1.item.name)));
  expect(about).toContain(a1.item.name);
  expect(about).not.toContain(b1.item.name);
  expect(about).not.toContain(b1.warehouse.name);
});

test('many newer entries of a foreign venue take no place on a page, and what is older is found', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const founder = new Founder(stock);
  const venue = await founder.venue();
  const own: string[] = [];
  const record = async (warehouse: { readonly id: string; readonly name: string }) => {
    const body = documentOf(warehouse, [documentLine(world.a1.item, '1', '10')]);
    await stock.record('goods_receipt', body);
    return body.id;
  };
  for (let index = 0; index < 101; index += 1) own.push(await record(venue.warehouse));
  for (let index = 0; index < 120; index += 1) await record(world.b1.warehouse);
  const reader = await hireWithRole(access, forVenues('accountant', venue));
  const { entries, pages } = await wholeJournal(access, reader.token);
  expect(pages.slice(0, -1).every((length) => length === 100), `pages of ${pages.join(', ')}`).toBe(true);
  expect(pages.length).toBeGreaterThan(1);
  const receipts = entries.filter(({ action }) => action === 'goods_receipt_recorded').map(({ documentId }) => String(documentId));
  expect(receipts).toEqual(own.toReversed());
});

test('an entry about a person is read by who sees that person in «Сотрудники», and by nobody else', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const colleague = await hireWithRole(access, forVenues('assistant_manager', world.a1.venue));
  const newcomer = await hireWithRole(access, null);
  const entries = JSON.stringify((await wholeJournal(access, world.manager.token)).entries);
  expect(entries).toContain(colleague.name);
  for (const { name, phone } of [world.stranger, newcomer]) {
    expect.soft(entries.includes(name), name).toBe(false);
    expect.soft(entries.includes(phone), phone).toBe(false);
  }
  const ofOwner = JSON.stringify((await wholeJournal(access, await access.owner())).entries);
  for (const { name } of [colleague, world.stranger, newcomer]) expect.soft(ofOwner, name).toContain(name);
});
