import { randomUUID } from 'node:crypto';

import { changedTables, countRows, query } from '../../support/database.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { type DocumentBody, type DocumentKind, documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { ANNA, CREAM, EGG, expect, OLGA, PETR, type StockSystem, test } from '../../support/stock-system.js';

/** Every refusal stands next to the nearest thing that is allowed. After a refusal nothing is left behind. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const SECOND_MS = 1_000;
const MOST_LINES = 200;

function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}
const WRONG = refusal(400, 'invalid_request');
const NOT_FOUND = refusal(404, 'not_found');
const USER_UNKNOWN = refusal(401, 'user_unknown');
const NOT_FIRST = refusal(409, 'not_first_stocktake');
const TOO_EARLY = refusal(409, 'before_first_stocktake');

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}

/** Does something that must leave no trace in any table. */
async function expectNoTrace(stock: StockSystem, action: () => Promise<void>): Promise<void> {
  const before = countRows(stock.container);
  await action();
  expect(changedTables(before, countRows(stock.container)), 'tables with something new after a refusal').toEqual([]);
}

test('wrong numbers, lines, ids and moments are refused, and the same documents without the mistake are recorded', async ({
  stock,
}) => {
  const [chicken, cream, user] = await Promise.all([stock.item(), stock.item(CREAM), stock.user()]);
  const warehouse = stock.newWarehouse();
  const good = documentOf(warehouse, [documentLine(chicken, '9.5', '360')]);
  const withLine = (change: Record<string, unknown>) => ({ ...good, lines: [{ ...good.lines[0], ...change }] });
  const manyLines = (count: number) => Array.from({ length: count }, () => documentLine(cream, '1', '1'));

  const wrong: Record<string, unknown> = {
    'nothing arrived': withLine({ quantity: '0' }),
    'nothing arrived, with zeros': withLine({ quantity: '0.000' }),
    'less than nothing': withLine({ quantity: '-1' }),
    'four decimal places': withLine({ quantity: '1.0005' }),
    'a million': withLine({ quantity: '1000000' }),
    'a comma': withLine({ quantity: '9,5' }),
    'a power of ten': withLine({ quantity: '1e3' }),
    'no quantity': withLine({ quantity: '' }),
    'a quantity that is not a text': withLine({ quantity: 9.5 }),
    'a negative price': withLine({ price: '-0.01' }),
    'a tenth of a kopeck': withLine({ price: '360.005' }),
    'ten million': withLine({ price: '10000000' }),
    'no price': withLine({ price: undefined }),
    'a price that is not a number': withLine({ price: 'NaN' }),
    'no lines': { ...good, lines: [] },
    'too many lines': { ...good, lines: manyLines(MOST_LINES + 1) },
    'an id that is not a UUID': { ...good, id: '1' },
    'no id': { ...good, id: undefined },
    'a moment ten minutes ahead': { ...good, happenedAt: minutesAgo(-10) },
    'a moment that is not one': { ...good, happenedAt: 'вчера' },
    'a year that the database does not know': { ...good, happenedAt: '0000-01-01T00:00:00Z' },
    'long before RMS': { ...good, happenedAt: '1999-12-31T00:00:00Z' },
    'no moment': { ...good, happenedAt: undefined },
    'no document at all': [],
  };
  await expectNoTrace(stock, async () => {
    for (const [what, body] of Object.entries(wrong)) {
      expect.soft(said(await stock.api.send('goods_receipt', body, user)), what).toEqual(WRONG);
    }
    const twice = { ...good, lines: [documentLine(chicken, '1', '340'), documentLine(chicken, '2', '340')] };
    expect.soft(said(await stock.api.send('stocktake', twice, user)), 'one item twice in a stocktake').toEqual(WRONG);
    const negative = withLine({ quantity: '-1' });
    expect.soft(said(await stock.api.send('stocktake', negative, user)), 'a stocktake below zero').toEqual(WRONG);
    const unpriced = withLine({ price: undefined });
    expect.soft(said(await stock.api.send('stocktake', unpriced, user)), 'an opening without a price').toEqual(WRONG);
  });
  expect(await stock.api.stock(warehouse)).toEqual([]);

  const right: Record<string, [DocumentKind, DocumentBody]> = {
    'the id of all the refused ones': ['goods_receipt', good],
    'a gram': ['goods_receipt', documentOf(warehouse, [documentLine(chicken, '0.001', '360')])],
    'almost a million': ['goods_receipt', documentOf(warehouse, [documentLine(chicken, '999999.999', '360')])],
    'for nothing': ['goods_receipt', documentOf(warehouse, [documentLine(chicken, '1', '0')])],
    'almost ten million': ['goods_receipt', documentOf(warehouse, [documentLine(chicken, '1', '9999999.99')])],
    'two hundred lines': ['goods_receipt', documentOf(warehouse, manyLines(MOST_LINES))],
    'a clock that is three minutes fast': [
      'goods_receipt',
      documentOf(warehouse, [documentLine(chicken, '1', '360')], { happenedAt: minutesAgo(-3) }),
    ],
    'an opening balance of zero': ['stocktake', documentOf(stock.newWarehouse(), [documentLine(chicken, '0', '340')])],
  };
  for (const [what, [kind, body]] of Object.entries(right)) {
    const { status, body: answer } = await stock.api.send(kind, body, user);
    expect.soft(status, `${what}: ${JSON.stringify(answer)}`).toBe(201);
  }
});

test('an unknown warehouse or item is not found', async ({ stock }) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const warehouse = stock.newWarehouse();
  const unknown = { id: randomUUID(), name: 'unknown' };

  await expectNoTrace(stock, async () => {
    for (const kind of ['goods_receipt', 'stocktake'] as const) {
      const nowhere = documentOf(unknown, [documentLine(chicken, '1', '360')]);
      expect(said(await stock.api.send(kind, nowhere, user)), `${kind} in an unknown warehouse`).toEqual(NOT_FOUND);
      const nothing = documentOf(warehouse, [documentLine(chicken, '1', '360'), documentLine(unknown, '1', '360')]);
      expect(said(await stock.api.send(kind, nothing, user)), `${kind} of an unknown item`).toEqual(NOT_FOUND);
    }
  });

  expect(said(await stock.api.ask(`/api/warehouses/${unknown.id}/stock`))).toEqual(NOT_FOUND);
  expect(await stock.api.stock(warehouse), 'a known warehouse without anything is empty, not missing').toEqual([]);
});

test('nobody records anything without saying who they are', async ({ stock }) => {
  const chicken = await stock.item();
  const warehouse = stock.newWarehouse();
  const body = () => documentOf(warehouse, [documentLine(chicken, '1', '360')]);

  await expectNoTrace(stock, async () => {
    for (const kind of ['goods_receipt', 'stocktake'] as const) {
      expect(said(await stock.api.send(kind, body(), undefined)), 'no header').toEqual(USER_UNKNOWN);
      expect(said(await stock.api.send(kind, body(), { id: randomUUID() })), 'an unknown id').toEqual(USER_UNKNOWN);
      expect(said(await stock.api.send(kind, body(), { id: 'anna' })), 'not even an id').toEqual(USER_UNKNOWN);
    }
  });

  for (const name of [ANNA, PETR, OLGA]) {
    await stock.record('goods_receipt', body(), await stock.user(name));
  }
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '3' });
});

test('an opening balance is possible only as the very first movement of an item in its warehouse', async ({ stock }) => {
  const [chicken, cream, egg, user] = await Promise.all([stock.item(), stock.item(CREAM), stock.item(EGG), stock.user()]);
  const warehouse = stock.newWarehouse();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340')]), user);
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(cream, '1', '250')]), user);
  const before = await stock.api.stock(warehouse);

  // Together with an item that has had no movements yet, first or last.
  const mixed = documentOf(warehouse, [documentLine(egg, '10', '12'), documentLine(cream, '5', '250')]);
  await expectNoTrace(stock, async () => {
    const again = documentOf(warehouse, [documentLine(chicken, '3', '340')]);
    expect(said(await stock.api.send('stocktake', again, user)), 'after an opening balance').toEqual(NOT_FIRST);
    // It happened before the receipt, but the receipt is already there.
    const late = documentOf(warehouse, [documentLine(cream, '3', '250')], { happenedAt: minutesAgo(60) });
    expect(said(await stock.api.send('stocktake', late, user)), 'after a receipt').toEqual(NOT_FIRST);
    expect(said(await stock.api.send('stocktake', mixed, user))).toEqual(NOT_FIRST);
    expect(said(await stock.api.send('stocktake', { ...mixed, lines: mixed.lines.toReversed() }, user))).toEqual(NOT_FIRST);
  });
  expect(await stock.api.stock(warehouse), 'neither the old item nor the new one has changed').toEqual(before);

  // The refused document is corrected and sent again under its own id.
  await stock.record('stocktake', { ...mixed, lines: [documentLine(egg, '10', '12')] }, user);
  expect(await stock.api.stock(warehouse)).toHaveLength(3);
  // In another warehouse the same item starts anew.
  await stock.record('stocktake', documentOf(stock.newWarehouse(), [documentLine(chicken, '3', '340')]), user);
});

test('a receipt cannot have happened before the opening balance, whenever it is recorded', async ({ stock }) => {
  const [chicken, cream, user] = await Promise.all([stock.item(), stock.item(CREAM), stock.user()]);
  const warehouse = stock.newWarehouse();
  const openedAt = minutesAgo(30);
  const justBefore = new Date(Date.parse(openedAt) - SECOND_MS).toISOString();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: openedAt }), user);
  const before = await stock.api.stock(warehouse);

  // The cream has no opening balance, so on its own it could be received at any time.
  const lines = [documentLine(cream, '1', '250'), documentLine(chicken, '9.5', '360')];
  const early = documentOf(warehouse, lines, { happenedAt: justBefore });
  await expectNoTrace(stock, async () => {
    expect(said(await stock.api.send('goods_receipt', early, user))).toEqual(TOO_EARLY);
    const reversed = { ...early, lines: lines.toReversed() };
    expect(said(await stock.api.send('goods_receipt', reversed, user))).toEqual(TOO_EARLY);
  });
  expect(await stock.api.stock(warehouse), 'the cream was not received either').toEqual(before);

  // At the very same moment the order of recording decides, so this one comes after the opening balance.
  await stock.record('goods_receipt', { ...early, happenedAt: openedAt }, user);
  const creamOnly = documentOf(warehouse, [documentLine(cream, '1', '250')], { happenedAt: justBefore });
  await stock.record('goods_receipt', creamOnly, user);
  expect(await stock.api.stock(warehouse)).toMatchObject([
    { name: chicken.name, quantity: '14.5', cost: '5120' },
    { name: cream.name, quantity: '2', cost: '500' },
  ]);
});

test('if the database refuses any part of a document, nothing of it is kept, and it can be sent again', async ({ stock }) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const { container } = stock;
  const warehouse = stock.newWarehouse();
  const rows = countRows(container);
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '5', '340')]), user);
  // The document with its parts, the calculated balance and the entry of the audit log.
  const tables = changedTables(rows, countRows(container));
  expect(tables.length).toBeGreaterThanOrEqual(3);

  for (const table of tables) {
    const next = stock.newWarehouse();
    const receipt = documentOf(next, [documentLine(chicken, '9.5', '360')]);
    query(
      container,
      `create schema scenario_refusal; create function scenario_refusal.refuse() returns trigger language plpgsql as
       $$ begin raise exception 'the disk of the scenario is full' using errcode = '53100'; end $$;
       create trigger scenario_refusal before insert or update on ${table} for each row execute function scenario_refusal.refuse();`,
    );
    try {
      await expectNoTrace(stock, async () => {
        const { status } = await stock.api.send('goods_receipt', receipt, user);
        expect(status, `${table} takes nothing, so nothing is recorded`).toBeGreaterThanOrEqual(500);
      });
      expect(await stock.api.stock(next), `without ${table}`).toEqual([]);
    } finally {
      query(container, 'drop schema if exists scenario_refusal cascade');
    }
    await stock.record('goods_receipt', receipt, user);
    expect(await stock.onlyRow(next), `after ${table} is repaired`).toMatchObject({ quantity: '9.5', cost: '3420' });
  }
});
