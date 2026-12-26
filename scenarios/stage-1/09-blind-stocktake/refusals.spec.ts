import { randomUUID } from 'node:crypto';

import { changedTables, countRows, query } from '../../support/database.js';
import { correctionOf, take } from '../../support/kitchen-api.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { type CountBody, counted, countOf, STOCK_COUNTS } from '../../support/stock-counts-api.js';
import { expect, NO_OPENING_BALANCE, NOT_FOUND, RECORDED_DIFFERENTLY, refusal, said, test, USER_UNKNOWN, WRONG } from '../../support/stock-counts-system.js';

/** Every refusal stands next to the nearest thing that is allowed. After a refusal nothing is left behind. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const MOST_LINES = 200;
const UNKNOWN: Named = { id: randomUUID(), name: 'unknown' };

test('wrong numbers, lines, moments and ids are refused, and the same count without the mistake is recorded', async ({ counts, kitchen, shop, stock }) => {
  test.setTimeout(120_000);
  const [oil, user] = [await shop.goods('l'), await stock.user()];
  await shop.receive([[oil, '5', '100']], 100);
  const many = await kitchen.manyGoods(MOST_LINES + 1);
  for (const half of [many.slice(0, MOST_LINES), many.slice(MOST_LINES)]) {
    await stock.record('goods_receipt', documentOf(shop.warehouse, half.map((item) => documentLine(item, '1', '1')), { happenedAt: minutesAgo(100) }), user);
  }
  const good = countOf(shop.warehouse, [counted(oil, '3')]);
  const withLine = (change: Record<string, unknown>) => ({ ...good, lines: [{ ...good.lines[0], ...change }] });
  const wrong: Record<string, unknown> = {
    'less than nothing': withLine({ quantity: '-1' }),
    'four decimal places': withLine({ quantity: '1.0005' }),
    'a million': withLine({ quantity: '1000000' }),
    'a comma': withLine({ quantity: '3,2' }),
    'a power of ten': withLine({ quantity: '1e3' }),
    'an empty quantity': withLine({ quantity: '' }),
    'a quantity that is not a text': withLine({ quantity: 3 }),
    'no quantity': withLine({ quantity: undefined }),
    'no item': withLine({ stockItemId: undefined }),
    'an item that is not a UUID': withLine({ stockItemId: 'масло' }),
    'no lines': { ...good, lines: [] },
    'too many lines': { ...good, lines: many.map((item) => counted(item, '1')) },
    'one item twice': { ...good, lines: [counted(oil, '1'), counted(oil, '1')] },
    'ten minutes ahead': { ...good, happenedAt: minutesAgo(-10) },
    'the last century': { ...good, happenedAt: '1999-12-31T23:59:59.000Z' },
    'a day and not a moment': { ...good, happenedAt: '2026-12-01' },
    'no moment': { ...good, happenedAt: undefined },
    'an id that is not a UUID': { ...good, id: '1' },
    'no id': { ...good, id: undefined },
    'no warehouse': { ...good, warehouseId: undefined },
    'nothing at all': [],
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) expect.soft(said(await counts.send(body, user)), what).toEqual(WRONG);
    for (const nobody of [undefined, UNKNOWN, { id: 'anna' }]) expect.soft(said(await counts.send(good, nobody))).toEqual(USER_UNKNOWN);
  });

  expect((await counts.send(good, user)).status, 'the id of all the refused ones is still free').toBe(201);
  const most = countOf(shop.warehouse, many.slice(1).map((item) => counted(item, '2')));
  expect((await counts.send(most, user)).status, 'two hundred items').toBe(201);
  expect((await counts.show(most.id)).lines.map(({ stockItemId }) => stockItemId), 'in the order in which they were written').toEqual(most.lines.map(({ stockItemId }) => stockItemId));
});

test('what nobody has ever brought in cannot be counted, and then nothing of the count is recorded', async ({ counts, kitchen, shop, stock }) => {
  const [oil, salt, sold] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  const user = await stock.user();
  await shop.receive([[oil, '5', '100']], 100);
  // Known in another warehouse, and named by the till in this one.
  await stock.record('goods_receipt', documentOf(stock.newWarehouse(), [documentLine(salt, '1', '1')]));
  await shop.sell(shop.shift([shop.receipt(60, shop.line(await shop.dish([take(sold, '1')]), '1'))]));
  const good = countOf(shop.warehouse, [counted(oil, '3')], { happenedAt: shop.iso(50) });

  await kitchen.expectNoTrace(async () => {
    expect(said(await counts.send({ ...good, lines: [counted(oil, '3'), counted(salt, '1')] }, user))).toEqual(NO_OPENING_BALANCE);
    expect(said(await counts.send({ ...good, lines: [counted(sold, '0')] }, user)), 'a sale is no opening balance').toEqual(NO_OPENING_BALANCE);
    // At that moment nobody had brought the oil yet.
    expect(said(await counts.send({ ...good, happenedAt: shop.iso(101) }, user))).toEqual(NO_OPENING_BALANCE);
  });
  expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '5', cost: '500', averagePrice: '100' } });

  const early = countOf(shop.warehouse, [counted(oil, '4')], { happenedAt: shop.iso(100) });
  for (const body of [early, good]) expect((await counts.send(body, user)).status, 'at the very moment of the delivery, and later').toBe(201);
});

test('before an opening balance there was nothing to be counted', async ({ counts, kitchen, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.open([[oil, '5', '100']], 100);
  await kitchen.expectNoTrace(async () => {
    expect(said(await counts.send(countOf(shop.warehouse, [counted(oil, '3')], { happenedAt: shop.iso(101) }), await stock.user()))).toEqual(NO_OPENING_BALANCE);
  });
});

test('if several things are wrong: the id first, then what nobody knows, then the moment, and the missing opening balance last', async ({ counts, shop, stock }) => {
  const [oil, salt, user] = [await shop.goods('l'), await shop.goods(), await stock.user()];
  await shop.receive([[oil, '5', '100']], 100);
  const recorded = countOf(shop.warehouse, [counted(oil, '3')]);
  expect((await counts.send(recorded, user)).status).toBe(201);
  const [late, strange] = [minutesAgo(-10), [counted(salt, '1')]];

  expect(said(await counts.send({ ...recorded, lines: [counted(UNKNOWN, '1')], happenedAt: late }, user))).toEqual(RECORDED_DIFFERENTLY);
  const next = countOf(shop.warehouse, strange, { happenedAt: late });
  expect(said(await counts.send({ ...next, warehouseId: UNKNOWN.id }, user))).toEqual(NOT_FOUND);
  expect(said(await counts.send({ ...next, lines: [...strange, counted(UNKNOWN, '1')] }, user))).toEqual(NOT_FOUND);
  expect(said(await counts.send(next, user))).toEqual(WRONG);
  expect(said(await counts.send({ ...next, happenedAt: minutesAgo(1) }, user))).toEqual(NO_OPENING_BALANCE);
});

test('a count is shown by its own address, and nothing else is', async ({ counts, shop, stock }) => {
  const oil = await shop.goods('l');
  const receipt = await shop.receive([[oil, '5', '100']], 100);
  const opening = await shop.open([[await shop.goods(), '5', '100']], 100);
  for (const id of [UNKNOWN.id, receipt, opening]) expect(said(await counts.ask(id))).toEqual(NOT_FOUND);
  expect(said(await counts.ask('1'))).toEqual(WRONG);

  const body = countOf(shop.warehouse, [counted(oil, '3.250')]);
  expect((await counts.send(body, await stock.user())).status).toBe(201);
  expect((await counts.show(body.id)).id).toBe(body.id);
});

test('among all documents a count has lines without a price, and nobody can correct it', async ({ counts, kitchen, shop, stock }) => {
  const [oil, user] = [await shop.goods('l'), await stock.user()];
  await shop.receive([[oil, '5', '100']], 100);
  const body = countOf(shop.warehouse, [counted(oil, '3.25')]);
  expect((await counts.send(body, user)).status).toBe(201);

  const document = await kitchen.api.document(body.id);
  expect(document).toMatchObject({ id: body.id, kind: 'stock_count', version: 1, warehouseName: shop.warehouse.name, userName: user.name });
  expect(Date.parse(document.happenedAt)).toBe(Date.parse(body.happenedAt));
  expect(document.lines, 'no price, not even an empty one').toEqual([{ lineNumber: 1, name: oil.name, unit: 'l', quantity: '3.25' }]);

  await kitchen.expectNoTrace(async () => {
    for (const kind of ['stocktake', 'goods_receipt'] as const) {
      expect(said(await kitchen.api.sendCorrection(kind, body.id, correctionOf(1, { 1: '10' }), user)), `as a ${kind}`).toEqual(NOT_FOUND);
    }
    const { status } = await stock.api.post(`${STOCK_COUNTS}/${body.id}/corrections`, correctionOf(1, { 1: '10' }), user);
    expect(status, 'there is no such address').toBe(404);
  });
});

test('if the database refuses any part of a count, nothing of it is kept, and it can be sent again', async ({ counts, kitchen, shop, stock }) => {
  test.setTimeout(120_000);
  const { container } = stock;
  const [oil, user] = [await shop.goods('l'), await stock.user()];
  await shop.receive([[oil, '5', '100']], 100);
  const next = (): CountBody => countOf(shop.warehouse, [counted(oil, '3')]);
  const rows = countRows(container);
  expect((await counts.send(next(), user)).status).toBe(201);
  const added = changedTables(rows, countRows(container));
  expect(added, 'also what it has found').toContain('rms.stock_count_differences');
  expect(added).toContain('rms.audit_log');

  // The balance is only changed, so no row tells about it.
  for (const table of new Set([...added, 'rms.stock_balances'])) {
    const body = { ...next(), lines: [counted(oil, '2')] };
    const before = await shop.readStock();
    query(
      container,
      `create schema scenario_refusal; create function scenario_refusal.refuse() returns trigger language plpgsql as
       $$ begin raise exception 'the disk of the scenario is full' using errcode = '53100'; end $$;
       create trigger scenario_refusal before insert or update or delete on ${table} for each row execute function scenario_refusal.refuse();`,
    );
    try {
      await kitchen.expectNoTrace(async () => {
        expect((await counts.send(body, user)).status, `without ${table}`).toBeGreaterThanOrEqual(500);
      });
      expect(await shop.readStock(), `without ${table}`).toEqual(before);
    } finally {
      query(container, 'drop schema if exists scenario_refusal cascade');
    }
    expect((await counts.send(body, user)).status, `after ${table} is repaired`).toBe(201);
    expect((await counts.send({ ...next(), lines: [counted(oil, '3')] }, user)).status).toBe(201);
  }
});

test('a count without anything beside it: an unexpected price is not what somebody has counted', async ({ counts, shop, stock }) => {
  const oil = await shop.goods('l');
  await shop.receive([[oil, '5', '100']], 100);
  const body = countOf(shop.warehouse, [counted(oil, '3')]);
  const answer = await counts.send({ ...body, lines: [{ ...body.lines[0], price: '999' }] }, await stock.user());
  // Refused or not looked at, but never used.
  expect([201, 400]).toContain(answer.status);
  if (answer.status === 400) expect(said(answer)).toEqual(refusal(400, 'invalid_request'));
  else expect(await stock.onlyRow(shop.warehouse)).toMatchObject({ quantity: '3', cost: '300' });
});
