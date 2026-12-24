import { randomUUID } from 'node:crypto';

import { type DocumentBody, documentLine, documentOf, itemsOf, minutesAgo } from '../../support/stock-api.js';
import { CREAM, expect, type StockSystem, test } from '../../support/stock-system.js';

/** Scenario S30 and everything that may happen when a phone is not sure whether RMS has got its document. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const CREATED = 201;
const REPEATED = 200;
const CONFLICT = 409;

function sorted(numbers: readonly number[]): number[] {
  return numbers.toSorted((one, other) => one - other);
}

async function entriesOf(stock: StockSystem, ...ids: readonly string[]): Promise<number> {
  return (await stock.api.auditLog()).filter(({ documentId }) => ids.includes(documentId)).length;
}

/** The same content with the names of its fields in another order. */
function reordered(body: DocumentBody): unknown {
  const lines = body.lines.map(({ stockItemId, quantity, price }) => ({ price, quantity, stockItemId }));
  return { lines, happenedAt: body.happenedAt, warehouseId: body.warehouseId, id: body.id };
}

test('a receipt and an opening balance that are sent three times count once and get the first answer', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const opening = documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(9) });
  const receipt = documentOf(warehouse, [documentLine(chicken, '9.5', '360')]);
  const openingAnswer = await stock.record('stocktake', opening, user);
  const receiptAnswer = await stock.record('goods_receipt', receipt, user);
  // Meanwhile life goes on, and the first answer is not about the stock of today.
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '1', '360')]), user);

  for (const body of [receipt, reordered(receipt)]) {
    const again = await stock.api.send('goods_receipt', body, user);
    expect(again.status, JSON.stringify(again.body)).toBe(REPEATED);
    expect(again.body).toMatchObject({ id: receipt.id });
    expect(itemsOf(again)).toEqual(itemsOf(receiptAnswer));
  }
  for (const body of [opening, reordered(opening)]) {
    const again = await stock.api.send('stocktake', body, user);
    expect(again.status, `not the refusal of a second opening: ${JSON.stringify(again.body)}`).toBe(REPEATED);
    expect(itemsOf(again)).toEqual(itemsOf(openingAnswer));
  }

  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '15.5', cost: '5480' });
  expect(await entriesOf(stock, opening.id), 'one entry in the audit log').toBe(1);
  expect(await entriesOf(stock, receipt.id), 'one entry in the audit log').toBe(1);
});

test('the same receipt sent six times at the same moment is recorded by exactly one of them', async ({ stock }) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  // Several times: a race does not always happen.
  for (let round = 1; round <= 3; round += 1) {
    const warehouse = stock.newWarehouse();
    const receipt = documentOf(warehouse, [documentLine(chicken, '9.5', '360')]);
    const answers = await Promise.all(Array.from({ length: 6 }, () => stock.api.send('goods_receipt', receipt, user)));

    expect(sorted(answers.map(({ status }) => status))).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
    for (const answer of answers) expect(itemsOf(answer)).toMatchObject([{ quantity: '9.5', cost: '3420' }]);
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420', averagePrice: '360' });
    expect(await entriesOf(stock, receipt.id)).toBe(1);
  }
});

test('different receipts at the same moment all count, whatever the order of their lines', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, cream, user] = await Promise.all([stock.item(), stock.item(CREAM), stock.user()]);
  const opening = [documentLine(chicken, '5', '340'), documentLine(cream, '1', '200')];
  await stock.record('stocktake', documentOf(warehouse, opening, { happenedAt: minutesAgo(9) }), user);

  // The items in turns: whoever takes them one by one gets stuck when two receipts wait for each other.
  const receipts = Array.from({ length: 10 }, (_, index) => {
    const lines = [documentLine(chicken, '9.5', '360'), documentLine(cream, '0.1', '250.01')];
    return documentOf(warehouse, index % 2 ? lines : lines.toReversed());
  });
  const answers = await Promise.all(receipts.map((receipt) => stock.api.send('goods_receipt', receipt, user)));

  expect(answers.map(({ status }) => status)).toEqual(receipts.map(() => CREATED));
  // 5 x 340 + 95 x 360 = 35900 and 1 x 200 + 1 x 250.01 = 450.01.
  expect(await stock.api.stock(warehouse)).toMatchObject([
    { name: chicken.name, quantity: '100', cost: '35900', averagePrice: '359' },
    { name: cream.name, quantity: '2', cost: '450.01', averagePrice: '225.01' },
  ]);
  const seen = answers.map((answer) => itemsOf(answer).find(({ name }) => name === chicken.name)?.quantity);
  const steps = receipts.map((_, index) => String(5 + 9.5 * (index + 1)));
  expect(new Set(seen), 'one calculation at a time: every receipt sees the ones before it').toEqual(new Set(steps));
  expect(await entriesOf(stock, ...receipts.map(({ id }) => id))).toBe(receipts.length);
});

test('two people enter the opening balance of one item at the same moment: one of them is told that it exists', async ({
  stock,
}) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  for (let round = 1; round <= 3; round += 1) {
    const warehouse = stock.newWarehouse();
    const openings = [1, 2].map(() => documentOf(warehouse, [documentLine(chicken, '5', '340')]));
    const answers = await Promise.all(openings.map((opening) => stock.api.send('stocktake', opening, user)));

    expect(sorted(answers.map(({ status }) => status))).toEqual([CREATED, CONFLICT]);
    expect(answers.find(({ status }) => status === CONFLICT)?.body).toEqual({ error: 'not_first_stocktake' });
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '5', cost: '1700' });
  }
});

test.describe('the same id with another content', () => {
  test('is refused whatever the difference is, and the first content stays', async ({ stock }) => {
    const [warehouse, other] = [stock.newWarehouse(), stock.newWarehouse()];
    const [chicken, cream, user] = await Promise.all([stock.item(), stock.item(CREAM), stock.user()]);
    const line = documentLine(chicken, '9.5', '360');
    const receipt = documentOf(warehouse, [line, documentLine(cream, '1', '250')]);
    await stock.record('goods_receipt', receipt, user);
    const before = await stock.api.stock(warehouse);
    const [, creamLine] = receipt.lines;
    if (!creamLine) throw new Error('The receipt has two lines');

    const differences: Record<string, DocumentBody> = {
      quantity: { ...receipt, lines: [{ ...line, quantity: '9.501' }, creamLine] },
      price: { ...receipt, lines: [{ ...line, price: '360.01' }, creamLine] },
      item: { ...receipt, lines: [line, { ...line, quantity: '1', price: '250' }] },
      'one line more': { ...receipt, lines: [...receipt.lines, creamLine] },
      'one line less': { ...receipt, lines: [line] },
      warehouse: { ...receipt, warehouseId: other.id },
      'moment of happening': { ...receipt, happenedAt: minutesAgo(5) },
    };
    for (const [what, body] of Object.entries(differences)) {
      const { status, body: refusal } = await stock.api.send('goods_receipt', body, user);
      expect.soft({ status, refusal }, what).toEqual({ status: CONFLICT, refusal: { error: 'recorded_differently' } });
    }
    const asStocktake = await stock.api.send('stocktake', { ...receipt, warehouseId: other.id }, user);
    expect(asStocktake.status, 'a stocktake with the id of a receipt').toBe(CONFLICT);
    expect(asStocktake.body).toEqual({ error: 'recorded_differently' });

    expect((await stock.api.send('goods_receipt', receipt, user)).status, 'the first content again').toBe(REPEATED);
    expect(await stock.api.stock(warehouse)).toEqual(before);
    expect(await stock.api.stock(other)).toEqual([]);
    expect(await entriesOf(stock, receipt.id)).toBe(1);
  });

  test('at the same moment: one of them is recorded, the other is refused', async ({ stock }) => {
    const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
    for (let round = 1; round <= 3; round += 1) {
      const warehouse = stock.newWarehouse();
      const id = randomUUID();
      const receipts = ['1', '2'].map((quantity) => documentOf(warehouse, [documentLine(chicken, quantity, '360')], { id }));
      const answers = await Promise.all(receipts.map((receipt) => stock.api.send('goods_receipt', receipt, user)));

      expect(sorted(answers.map(({ status }) => status))).toEqual([CREATED, CONFLICT]);
      const winner = receipts[answers.findIndex(({ status }) => status === CREATED)];
      expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: winner?.lines[0]?.quantity });
    }
  });
});
