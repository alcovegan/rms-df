import { randomUUID } from 'node:crypto';

import { createRandom } from '../../support/exact-stock.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { type AgreedPriceBody, orderLine, orderOf, type ShownPrice } from '../../support/purchases-api.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import type { Named } from '../../support/stock-api.js';

/** Which agreed price is in force on a day. Only that one can be ordered at. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const CHANGED = { status: 409, body: { error: 'agreed_price_changed' } };

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}

/** The first day, the last one and the price. Days are counted from today. */
type Term = readonly [from: number, to: number | null, price: string];

interface Agreed {
  readonly bodies: readonly AgreedPriceBody[];
  readonly shown: readonly ShownPrice[];
  readonly today: string;
}

async function agreeAll(purchases: Purchases, supplier: Named, item: Named, terms: readonly Term[]): Promise<Agreed> {
  const today = await purchases.api.today();
  const bodies: AgreedPriceBody[] = [];
  for (const [from, to, price] of terms) {
    const term = { validFrom: dayAfter(today, from), validTo: to === null ? null : dayAfter(today, to) };
    bodies.push(await purchases.agree(supplier, item, price, term));
  }
  const { prices } = await purchases.api.supplier(supplier);
  return { bodies, today, shown: prices.filter(({ stockItemId }) => stockItemId === item.id) };
}

/** Tries to order at every one of the prices. Returns the ones that were accepted. */
async function orderableAt(purchases: Purchases, supplier: Named, { bodies }: Pick<Agreed, 'bodies'>): Promise<string[]> {
  const { stock } = purchases;
  const [warehouse, user] = [stock.newWarehouse(), await stock.user()];
  const accepted: string[] = [];
  for (const body of bodies) {
    const order = orderOf(supplier, warehouse, [orderLine('1', body)]);
    const answer = await purchases.api.sendOrder(order, user);
    if (answer.status !== 201) {
      expect(said(answer), `at ${body.price}`).toEqual(CHANGED);
      continue;
    }
    accepted.push(body.price);
    expect((await purchases.api.order(order)).lines).toMatchObject([{ agreedPrice: body.price }]);
  }
  return accepted;
}

const CASES: readonly { readonly what: string; readonly terms: readonly Term[]; readonly today: string | undefined; readonly shown: readonly string[] }[] = [
  { what: 'it begins today', terms: [[0, null, '350']], today: '350', shown: ['350'] },
  { what: 'today is its last day', terms: [[-5, 0, '350']], today: '350', shown: ['350'] },
  { what: 'it is only for today', terms: [[0, 0, '350']], today: '350', shown: ['350'] },
  { what: 'yesterday was its last day', terms: [[-5, -1, '350']], today: undefined, shown: [] },
  { what: 'it begins tomorrow', terms: [[1, null, '350']], today: undefined, shown: ['350'] },
  { what: 'a later beginning replaces the earlier one', terms: [[-9, null, '350'], [-2, null, '360']], today: '360', shown: ['360'] },
  { what: 'whatever was recorded first', terms: [[-2, null, '360'], [-9, null, '350']], today: '360', shown: ['360'] },
  { what: 'the later one has ended, and the earlier one does not come back', terms: [[-9, null, '350'], [-5, -1, '300']], today: undefined, shown: [] },
  { what: 'today is the last day of the later one', terms: [[-9, null, '350'], [-5, 0, '300']], today: '300', shown: ['300'] },
  { what: 'of two with the same first day the one that was recorded later', terms: [[0, null, '350'], [0, null, '340'], [-1, null, '330']], today: '340', shown: ['340'] },
  { what: 'recorded later with the same first day, and already over', terms: [[-3, null, '350'], [-3, -1, '340']], today: undefined, shown: [] },
  { what: 'one in force and one of the future', terms: [[7, null, '370'], [-9, null, '350']], today: '350', shown: ['350', '370'] },
  {
    what: 'of two of the future with the same first day the one that was recorded later',
    terms: [[-9, null, '350'], [3, 4, '370'], [3, null, '371'], [1, 1, '355']],
    today: '350',
    shown: ['350', '355', '371'],
  },
];

for (const { what, terms, today, shown } of CASES) {
  test(`${what}: ${today === undefined ? 'nothing can be ordered' : `ordered at ${today}`}`, async ({ purchases }) => {
    const [supplier, { meat }] = [purchases.supplier(), await purchases.goods()];
    const agreed = await agreeAll(purchases, supplier, meat, terms);

    expect(agreed.shown.map(({ price }) => price), 'in force today and later, by the first day').toEqual(shown);
    for (const price of agreed.shown) {
      const body = agreed.bodies.find(({ id }) => id === price.id);
      expect(price).toEqual({ id: body?.id, stockItemId: meat.id, name: meat.name, unit: 'kg', price: body?.price, validFrom: body?.validFrom, validTo: body?.validTo });
    }
    expect(await orderableAt(purchases, supplier, agreed)).toEqual(today === undefined ? [] : [today]);
  });
}

test('sixty items with random terms agree with the rule', async ({ purchases }) => {
  test.setTimeout(120_000);
  const random = createRandom(61_226);
  const [supplier, user, items, today] = [purchases.supplier(), await purchases.stock.user(), await purchases.kitchen.manyGoods(60), await purchases.api.today()];
  const expected: string[] = [];
  const count = { ended: 0, future: 0, replaced: 0 };
  for (const item of items) {
    const bodies: AgreedPriceBody[] = [];
    for (let index = 0; index <= random(4); index += 1) {
      const from = random(7) - 4;
      const validTo = random(2) === 0 ? null : dayAfter(today, from + random(4));
      bodies.push(await purchases.agree(supplier, item, `${300 + index}`, { validFrom: dayAfter(today, from), validTo }, user));
    }
    /** Days as `ГГГГ-ММ-ДД` stand in the order of time. Of equal ones the last recorded one comes first. */
    const winnerOn = (day: string) =>
      bodies.toReversed().filter(({ validFrom }) => validFrom <= day).toSorted((one, other) => (one.validFrom === other.validFrom ? 0 : one.validFrom < other.validFrom ? 1 : -1))[0];
    const winner = winnerOn(today);
    const isOver = winner !== undefined && winner.validTo !== null && winner.validTo < today;
    const later = [...new Set(bodies.map(({ validFrom }) => validFrom).filter((day) => day > today))].map((day) => winnerOn(day)?.id ?? '');
    expected.push(...(winner && !isOver ? [winner.id] : []), ...later);
    count.ended += Number(isOver);
    count.future += later.length;
    count.replaced += Number(bodies.length > 1);
  }
  for (const [what, times] of Object.entries(count)) expect(times, what).toBeGreaterThan(5);

  const { prices } = await purchases.api.supplier(supplier);
  expect(prices.map(({ id }) => id).toSorted()).toEqual(expected.toSorted());
  const names = prices.map(({ name, validFrom }) => `${name} ${validFrom}`);
  expect(names, 'by name, and one item by the first day').toEqual(names.toSorted((one, other) => one.localeCompare(other, 'ru')));
});

test('every supplier has prices of their own, and suppliers stand by name', async ({ purchases, stock }) => {
  const { meat, oil } = await purchases.goods();
  const [first, second, silent] = [purchases.supplier(), purchases.supplier(), purchases.supplier()];
  const [cheap, dear] = [await purchases.agree(first, meat, '350'), await purchases.agree(second, meat, '360')];
  const ofOil = await purchases.agree(second, oil, '250');

  const all = await purchases.api.suppliers();
  const names = all.map(({ name }) => name);
  expect(names).toEqual(names.toSorted((one, other) => one.localeCompare(other, 'ru')));
  expect(all.find(({ id }) => id === silent.id)?.prices, 'nothing is agreed yet').toEqual([]);
  expect(all.find(({ id }) => id === first.id)?.prices).toMatchObject([{ id: cheap.id, price: '350' }]);

  const [warehouse, user] = [stock.newWarehouse(), await stock.user()];
  const send = async (lines: Parameters<typeof orderOf>[2]) => said(await purchases.api.sendOrder(orderOf(first, warehouse, lines), user));
  expect(await send([orderLine('1', dear)]), 'the price of somebody else').toEqual(CHANGED);
  expect(await send([{ ...orderLine('1', cheap), stockItemId: oil.id }]), 'the price of something else').toEqual(CHANGED);
  expect(await send([orderLine('1', ofOil)]), 'this supplier has none for it').toEqual(CHANGED);
  expect(await send([{ ...orderLine('1', cheap), agreedPriceId: randomUUID() }]), 'a price that nobody knows').toEqual(CHANGED);
  expect(await send([orderLine('1', cheap)])).toMatchObject({ status: 201 });
});

test('an order keeps the price that was agreed when it was made', async ({ purchases, stock }) => {
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  const next = await purchases.agree(deal.supplier, meat, '365', { validFrom: await purchases.api.today() });

  expect(await purchases.api.order(deal.body)).toMatchObject({ lines: [{ agreedPrice: '350' }] });
  const user = await stock.user();
  expect(await purchases.api.sendOrder(deal.body, user), 'the same order sent again is not refused now').toMatchObject({ status: 200, body: { id: deal.body.id } });
  const old = orderOf(deal.supplier, deal.warehouse, deal.body.lines);
  expect(said(await purchases.api.sendOrder(old, user)), 'a new one at the old price is').toEqual(CHANGED);
  await purchases.order({ ...old, lines: [orderLine('10', next)] }, user);

  await deal.receive([[meat, '10', '365']]);
  expect(await deal.check('against the price of the order')).toMatchObject({ overpaid: '150', lines: [{ agreedPrice: '350' }] });
});
