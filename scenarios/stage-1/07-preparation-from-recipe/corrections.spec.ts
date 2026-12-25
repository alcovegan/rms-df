import { randomUUID } from 'node:crypto';

import { readRows } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { averagesBefore, contentOf, correctionOf, take } from '../../support/kitchen-api.js';
import { answerText, expect, type Kitchen, test } from '../../support/kitchen-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { type DocumentBody, documentLine, documentOf, itemsOf, minutesAgo, type Named, type StockItem } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** A correction is a new version of a document. The earlier ones stay as they were. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const CREATED = 201;
const REPEATED = 200;
const CONFLICT = 409;

function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}
function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}
const WRONG = refusal(400, 'invalid_request');
const NOT_FOUND = refusal(404, 'not_found');
const MEANWHILE = refusal(CONFLICT, 'changed_meanwhile');
const DIFFERENT = refusal(CONFLICT, 'recorded_differently');

interface Prepared {
  readonly warehouse: Named;
  readonly oil: StockItem;
  readonly eggs: StockItem;
  readonly sauce: StockItem;
  /** 1 l of oil at 200, 10 eggs at 12 and 1 l more at 300, recorded by Анна. */
  readonly receipt: DocumentBody;
  /** 1 kg of sauce out of 1 l of oil. */
  readonly cookingId: string;
}

async function prepare(kitchen: Kitchen): Promise<Prepared> {
  const { stock } = kitchen;
  const [oil, eggs, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  const lines = [documentLine(oil, '1', '200'), documentLine(eggs, '10', '12'), documentLine(oil, '1', '300')];
  const receipt = documentOf(warehouse, lines, { happenedAt: minutesAgo(30) });
  await stock.record('goods_receipt', receipt, await stock.user(ANNA));
  const { body } = await kitchen.cook(warehouse, recipe, '1', { happenedAt: minutesAgo(20) });
  return { warehouse, oil, eggs, sauce, receipt, cookingId: String(mappingOf(body)['id']) };
}

test('a document is shown as it is in force: a receipt, a cooking and an opening balance', async ({ kitchen, stock }) => {
  const { warehouse, oil, eggs, sauce, receipt, cookingId } = await prepare(kitchen);

  const shown = await kitchen.api.document(receipt.id);
  expect(shown).toMatchObject({ id: receipt.id, kind: 'goods_receipt', version: 1, warehouseName: warehouse.name, userName: ANNA });
  expect(Date.parse(shown.happenedAt)).toBe(Date.parse(receipt.happenedAt));
  expect(shown.preparation).toBeUndefined();
  expect(shown.lines, 'in the order in which they were written').toEqual([
    { lineNumber: 1, name: oil.name, unit: 'l', quantity: '1', price: '200' },
    { lineNumber: 2, name: eggs.name, unit: 'piece', quantity: '10', price: '12' },
    { lineNumber: 3, name: oil.name, unit: 'l', quantity: '1', price: '300' },
  ]);

  const cooking = await kitchen.api.document(cookingId);
  expect(cooking).toMatchObject({ id: cookingId, kind: 'cooking', version: 1, warehouseName: warehouse.name });
  expect(cooking.preparation).toEqual({ name: sauce.name, unit: 'kg', quantity: '1' });
  expect(cooking.lines, 'without any price').toEqual([{ lineNumber: 1, name: oil.name, unit: 'l', quantity: '1' }]);

  const opening = documentOf(stock.newWarehouse(), [documentLine(eggs, '0', '12')]);
  await stock.record('stocktake', opening);
  expect(await kitchen.api.document(opening.id)).toMatchObject({ kind: 'stocktake', lines: [{ quantity: '0', price: '12' }] });

  expect(said(await stock.api.ask(`/api/documents/${randomUUID()}`))).toEqual(NOT_FOUND);
});

test('a corrected price makes the next version, and nothing else of the document changes', async ({ kitchen, stock }) => {
  const { warehouse, oil, sauce, receipt } = await prepare(kitchen);
  const [petr, before] = [await stock.user(PETR), await kitchen.api.document(receipt.id)];
  const body = correctionOf(1, { 3: '400' });

  let answer: StatusAnswer | undefined;
  const tables = await kitchen.tablesAddedTo(async () => {
    answer = await kitchen.api.sendCorrection('goods_receipt', receipt.id, body, petr);
  });

  if (!answer) throw new Error('The correction has been sent');
  expect(answer.status, answerText(answer)).toBe(CREATED);
  expect(answer.body).toMatchObject({ id: body.id });
  // The oil was 250 a litre and becomes 300.
  expect(averagesBefore(answer)).toEqual(new Map([[oil.id, '250'], [sauce.id, '250']]));
  const after = await kitchen.api.document(receipt.id);
  const lines = before.lines.map((line) => (line.lineNumber === 3 ? { ...line, price: '400' } : line));
  expect({ ...after, userName: '' }).toEqual({ ...before, userName: '', version: 2, lines });
  const rows = await kitchen.rows(warehouse);
  expect(rows.get(oil.id)).toMatchObject({ quantity: '1', cost: '300' });
  expect(rows.get(sauce.id)).toMatchObject({ quantity: '1', cost: '300' });

  // Version 1 is still there: every table that has got something new has all of its earlier rows.
  expect(tables.size, 'the new version, its lines and the audit log').toBeGreaterThanOrEqual(2);
  for (const [table, earlier] of tables) {
    expect(readRows(stock.container, table), table).toEqual(expect.arrayContaining([...earlier]));
  }
});

test('a correction that is sent three times counts once and gets the first answer, also after another correction', async ({ kitchen, stock }) => {
  const { warehouse, receipt } = await prepare(kitchen);
  const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
  const body = correctionOf(1, { 1: '210', 2: '12.50' });
  const first = await kitchen.api.sendCorrection('goods_receipt', receipt.id, body, anna);
  expect(first.status, answerText(first)).toBe(CREATED);
  expect((await kitchen.api.sendCorrection('goods_receipt', receipt.id, body, anna)).status).toBe(REPEATED);
  const next = await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(2, { 1: '500' }), petr);
  expect(next.status, answerText(next)).toBe(CREATED);
  const now = await stock.api.stock(warehouse);

  await kitchen.expectNoTrace(async () => {
    for (const again of [body, { ...body, prices: [{ lineNumber: 1, price: '210.00' }, { lineNumber: 2, price: '12.5' }] }]) {
      const answer = await kitchen.api.sendCorrection('goods_receipt', receipt.id, again, anna);
      expect(answer.status, `it still says version 1: ${answerText(answer)}`).toBe(REPEATED);
      expect(contentOf(answer)).toEqual(contentOf(first));
    }
  });
  expect(await stock.api.stock(warehouse)).toEqual(now);
  expect(await kitchen.api.document(receipt.id)).toMatchObject({ version: 3, lines: [{ price: '500' }, { price: '12.5' }, { price: '300' }] });
});

test('the same correction six times at the same moment is recorded by exactly one of them', async ({ kitchen, stock }) => {
  const user = await stock.user();
  for (let round = 1; round <= 3; round += 1) {
    const { receipt } = await prepare(kitchen);
    const body = correctionOf(1, { 1: '210' });
    const answers = await Promise.all(Array.from({ length: 6 }, () => kitchen.api.sendCorrection('goods_receipt', receipt.id, body, user)));

    const statuses = answers.map(({ status }) => status).toSorted((one, other) => one - other);
    expect(statuses).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
    const [some] = answers;
    for (const answer of answers) expect(contentOf(answer)).toEqual(some && contentOf(some));
    expect((await kitchen.api.document(receipt.id)).version).toBe(2);
  }
});

test.describe('two people correct one document', () => {
  test('one after the other: the second one has seen an old version and is told so', async ({ kitchen, stock }) => {
    const { warehouse, receipt } = await prepare(kitchen);
    const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
    await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '210' }), anna);
    const now = await stock.api.stock(warehouse);
    const late = correctionOf(1, { 3: '310' });

    await kitchen.expectNoTrace(async () => {
      expect(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, late, petr))).toEqual(MEANWHILE);
      const same = correctionOf(1, { 1: '210' });
      expect(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, same, petr)), 'also with the same price').toEqual(MEANWHILE);
    });
    expect(await stock.api.stock(warehouse)).toEqual(now);

    // They look at the new version and send their price again under the same id.
    const answer = await kitchen.api.sendCorrection('goods_receipt', receipt.id, { ...late, version: 2 }, petr);
    expect(answer.status, answerText(answer)).toBe(CREATED);
    expect(await kitchen.api.document(receipt.id), 'both prices count').toMatchObject({
      version: 3,
      lines: [{ price: '210' }, { price: '12' }, { price: '310' }],
    });
  });

  test('at the same moment: one of them is recorded, the other is told', async ({ kitchen, stock }) => {
    const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
    for (let round = 1; round <= 3; round += 1) {
      const { receipt } = await prepare(kitchen);
      const answers = await Promise.all([
        kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '210' }), anna),
        kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '220' }), petr),
      ]);

      expect(answers.map(({ status }) => status).toSorted((one, other) => one - other)).toEqual([CREATED, CONFLICT]);
      expect(answers.find(({ status }) => status === CONFLICT)?.body).toEqual({ error: 'changed_meanwhile' });
      const { version, lines } = await kitchen.api.document(receipt.id);
      expect(version).toBe(2);
      expect(lines[0]?.price).toBe(answers[0].status === CREATED ? '210' : '220');
    }
  });
});

test('wrong corrections are refused and leave nothing behind, and the nearest right one is recorded', async ({ kitchen, stock }) => {
  const { warehouse, receipt, cookingId } = await prepare(kitchen);
  const [anna, olga] = await Promise.all([stock.user(ANNA), stock.user(OLGA)]);
  const opening = documentOf(stock.newWarehouse(), [documentLine(await kitchen.goods(), '1', '100')]);
  await stock.record('stocktake', opening);
  const now = await stock.api.stock(warehouse);
  const good = correctionOf(1, { 1: '210' });
  const pricing = (prices: unknown) => ({ ...good, prices });

  const wrong: Record<string, unknown> = {
    'nothing is different': pricing([{ lineNumber: 1, price: '200' }]),
    'nothing is different, only written so': pricing([{ lineNumber: 1, price: '200.00' }, { lineNumber: 2, price: '12.0' }]),
    'no prices': pricing([]),
    'a line that is not there': pricing([{ lineNumber: 1, price: '210' }, { lineNumber: 4, price: '1' }]),
    'line zero': pricing([{ lineNumber: 0, price: '210' }]),
    'one line twice': pricing([{ lineNumber: 1, price: '210' }, { lineNumber: 1, price: '220' }]),
    'a negative price': pricing([{ lineNumber: 1, price: '-1' }]),
    'a tenth of a kopeck': pricing([{ lineNumber: 1, price: '210.005' }]),
    'ten million': pricing([{ lineNumber: 1, price: '10000000' }]),
    'a comma': pricing([{ lineNumber: 1, price: '210,5' }]),
    'a number of JSON': pricing([{ lineNumber: 1, price: 210 }]),
    'no version': { ...good, version: undefined },
    'an id that is not a UUID': { ...good, id: '1' },
  };
  await kitchen.expectNoTrace(async () => {
    for (const [what, body] of Object.entries(wrong)) {
      expect.soft(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, body, anna)), what).toEqual(WRONG);
    }
    const nowhere: Record<string, [kind: 'goods_receipt' | 'stocktake', id: string]> = {
      'an unknown document': ['goods_receipt', randomUUID()],
      'a cooking': ['goods_receipt', cookingId],
      'an opening balance at the address of receipts': ['goods_receipt', opening.id],
      'a receipt at the address of stocktakes': ['stocktake', receipt.id],
      'a cooking at the address of stocktakes': ['stocktake', cookingId],
    };
    for (const [what, [kind, id]] of Object.entries(nowhere)) {
      expect.soft(said(await kitchen.api.sendCorrection(kind, id, good, anna)), what).toEqual(NOT_FOUND);
    }
    for (const nobody of [undefined, { id: randomUUID() }]) {
      expect.soft(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, good, nobody))).toEqual(refusal(401, 'user_unknown'));
    }
  });
  expect(await stock.api.stock(warehouse)).toEqual(now);

  // One price is different, the other one is only repeated.
  const right = pricing([{ lineNumber: 1, price: '210' }, { lineNumber: 2, price: '12' }]);
  const answer = await kitchen.api.sendCorrection('goods_receipt', receipt.id, right, anna);
  expect(answer.status, answerText(answer)).toBe(CREATED);

  const other = documentOf(warehouse, [documentLine(await kitchen.goods(), '1', '100')]);
  await stock.record('goods_receipt', other, anna);
  await kitchen.expectNoTrace(async () => {
    const differences: Record<string, unknown> = {
      'another price': pricing([{ lineNumber: 1, price: '211' }, { lineNumber: 2, price: '12' }]),
      'another line': pricing([{ lineNumber: 3, price: '210' }]),
    };
    for (const [what, body] of Object.entries(differences)) {
      expect.soft(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, body, anna)), what).toEqual(DIFFERENT);
    }
    expect.soft(said(await kitchen.api.sendCorrection('goods_receipt', receipt.id, right, olga)), 'another person').toEqual(DIFFERENT);
    const elsewhere = pricing([{ lineNumber: 1, price: '210' }]);
    expect.soft(said(await kitchen.api.sendCorrection('goods_receipt', other.id, elsewhere, anna)), 'another document').toEqual(DIFFERENT);
  });
});

test('a receipt that is sent again after its correction still gets its own first answer', async ({ kitchen, stock }) => {
  const oil = await kitchen.goods();
  const user = await stock.user();
  const receipt = documentOf(stock.newWarehouse(), [documentLine(oil, '2', '200')]);
  const first = await stock.record('goods_receipt', receipt, user);
  const answer = await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '300' }), user);
  expect(answer.status, answerText(answer)).toBe(CREATED);

  const again = await stock.api.send('goods_receipt', receipt, user);
  expect(again.status, 'the first version is what has been sent').toBe(REPEATED);
  expect(itemsOf(again)).toEqual(itemsOf(first));
  const corrected = { ...receipt, lines: [documentLine(oil, '2', '300')] };
  expect(said(await stock.api.send('goods_receipt', corrected, user))).toEqual(DIFFERENT);
});
