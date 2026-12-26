import type { StatusAnswer } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { type CountBody, counted, countedRowsOf, countOf } from '../../support/stock-counts-api.js';
import { expect, RECORDED_DIFFERENTLY, said, test } from '../../support/stock-counts-system.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** A phone that is not sure sends the same count again, and two people count at the same moment. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const CREATED = 201;
const REPEATED = 200;
const BUSY = 503;

function sorted(answers: readonly StatusAnswer[]): number[] {
  return answers.map(({ status }) => status).toSorted((one, other) => one - other);
}

test('a count that is sent again gets the very first answer, whatever has happened since', async ({ counts, shop, stock }) => {
  const [oil, salt, user] = [await shop.goods('l'), await shop.goods(), await stock.user()];
  const delivery = await shop.receive([[oil, '5', '100'], [salt, '2', '10']], 200);
  const body = countOf(shop.warehouse, [counted(oil, '3.5'), counted(salt, '2')], { happenedAt: shop.iso(100) });
  const first = await counts.send(body, user);
  expect(first.status).toBe(CREATED);
  shop.rememberCount(body);

  await shop.correct('goods_receipt', delivery, { 1: '200' });
  await shop.receive([[oil, '1', '90']], 150);
  await shop.count([[oil, '1']], 50);
  const { id, warehouseId, happenedAt, lines } = body;
  const again: Record<string, CountBody> = {
    'the same': body,
    'another order of the fields': { lines, happenedAt, warehouseId, id },
    'zeros at the end': { ...body, lines: [counted(oil, '3.500'), counted(salt, '2.0')] },
    'the same moment written in another way': { ...body, happenedAt: happenedAt.replace(/Z$/, '+00:00') },
  };
  for (const [what, repeated] of Object.entries(again)) {
    const answer = await counts.send(repeated, user);
    expect.soft(answer.status, what).toBe(REPEATED);
    expect.soft(answer.body, what).toEqual(first.body);
  }

  await shop.check('it counts once');
  expect((await stock.api.auditLog()).filter(({ documentId }) => documentId === id), 'one entry of the journal').toHaveLength(1);
});

test('the same id with another content is refused whatever the difference is, and the first content stays', async ({ counts, kitchen, shop, stock }) => {
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  const [anna, petr] = [await stock.user(ANNA), await stock.user(PETR)];
  await shop.receive([[oil, '5', '100'], [salt, '2', '10']], 200);
  const body = countOf(shop.warehouse, [counted(oil, '3.5'), counted(salt, '2')], { happenedAt: shop.iso(100) });
  expect((await counts.send(body, anna)).status).toBe(CREATED);
  const receipt = documentOf(shop.warehouse, [documentLine(oil, '1', '100')], { happenedAt: shop.iso(150) });
  await stock.record('goods_receipt', receipt, anna);
  const elsewhere = stock.newWarehouse();

  await kitchen.expectNoTrace(async () => {
    const others: Record<string, CountBody> = {
      quantity: { ...body, lines: [counted(oil, '3.501'), counted(salt, '2')] },
      'nothing instead of something': { ...body, lines: [counted(oil, '3.5'), counted(salt, '0')] },
      item: { ...body, lines: [counted(oil, '3.5')] },
      moment: { ...body, happenedAt: shop.iso(99) },
      warehouse: { ...body, warehouseId: elsewhere.id },
    };
    for (const [what, other] of Object.entries(others)) expect.soft(said(await counts.send(other, anna)), what).toEqual(RECORDED_DIFFERENTLY);
    expect.soft(said(await counts.send(body, petr)), 'another person').toEqual(RECORDED_DIFFERENTLY);
    expect.soft(said(await counts.send({ ...body, id: receipt.id }, anna)), 'the id of a receipt').toEqual(RECORDED_DIFFERENTLY);
    // And the other way round: an opening balance or a receipt under the id of a count.
    for (const kind of ['stocktake', 'goods_receipt'] as const) {
      const priced = documentOf(shop.warehouse, [documentLine(oil, '3.5', '100'), documentLine(salt, '2', '10')], { id: body.id, happenedAt: body.happenedAt });
      expect.soft(said(await stock.api.send(kind, priced, anna)), `a ${kind}`).toEqual(RECORDED_DIFFERENTLY);
    }
  });
  expect((await counts.send(body, anna)).status, 'the first content again').toBe(REPEATED);
});

test('the same count six times at the same moment is recorded by exactly one of them', async ({ counts, shop, stock }) => {
  const [oil, user] = [await shop.goods('l'), await stock.user()];
  await shop.receive([[oil, '5', '100']], 200);
  // Several times: a race does not always happen.
  for (let round = 1; round <= 4; round += 1) {
    const body = countOf(shop.warehouse, [counted(oil, `${round}`)], { happenedAt: shop.iso(100 - round) });
    const answers = await Promise.all(Array.from({ length: 6 }, () => counts.send(body, user)));
    expect(sorted(answers)).toEqual([REPEATED, REPEATED, REPEATED, REPEATED, REPEATED, CREATED]);
    for (const answer of answers) expect(answer.body, 'all of them are told the same').toEqual(answers[0]?.body);
    shop.rememberCount(body);
  }
  await shop.check('four counts');
});

test('two people count the same shelf at the same moment: both counts are kept, and the later recorded one is the stock', async ({ counts, shop, stock }) => {
  const [oil, anna, petr] = [await shop.goods('l'), await stock.user(ANNA), await stock.user(PETR)];
  await shop.receive([[oil, '10', '100']], 200);
  for (let round = 1; round <= 5; round += 1) {
    const happenedAt = shop.iso(100 - round);
    const [ofAnna, ofPetr] = ['3.2', '3.5'].map((quantity) => countOf(shop.warehouse, [counted(oil, quantity)], { happenedAt })) as [CountBody, CountBody];
    const before = (await stock.onlyRow(shop.warehouse))?.quantity ?? '';

    const answers = await Promise.all([counts.send(ofAnna, anna), counts.send(ofPetr, petr)]);

    expect(answers.map(({ status }) => status)).toEqual([CREATED, CREATED]);
    // One of them saw what was there before, and the other one what the first one had counted.
    const books = answers.map((answer) => countedRowsOf(answer)[0]?.bookQuantity);
    const [first, second] = books[0] === before && books[1] === '3.2' ? [ofAnna, ofPetr] : [ofPetr, ofAnna];
    shop.rememberCount(first);
    shop.rememberCount(second);
    await shop.check(`round ${round}: ${books.join(' and ')}`);
  }
});

test('counts, deliveries and repetitions at the same time: all of them count, each once', async ({ counts, shop, stock }) => {
  const [oil, user] = [await shop.goods('l'), await stock.user()];
  await shop.receive([[oil, '10', '100']], 200);
  const deliveries = Array.from({ length: 6 }, (_, index) => documentOf(shop.warehouse, [documentLine(oil, '1', `${100 + index}`)], { happenedAt: shop.iso(150 - index) }));
  const found = Array.from({ length: 6 }, (_, index) => countOf(shop.warehouse, [counted(oil, `${index + 2}`)], { happenedAt: shop.iso(120 - index) }));
  const untilRecorded = async (send: () => Promise<StatusAnswer>): Promise<void> => {
    const { status } = await send();
    // Too many at once may be told to come again. Nothing is recorded then.
    if (status === BUSY) return untilRecorded(send);
    expect([CREATED, REPEATED]).toContain(status);
  };

  await Promise.all([
    ...deliveries.map((body) => untilRecorded(() => stock.api.send('goods_receipt', body, user))),
    ...[...found, ...found].map((body) => untilRecorded(() => counts.send(body, user))),
  ]);

  // Their moments are different, so the order of recording does not matter for what is there now.
  expect(await stock.onlyRow(shop.warehouse), 'the last count found seven').toMatchObject({ quantity: '7' });
  for (const [index, body] of found.entries()) {
    const { lines } = await counts.show(body.id);
    expect(lines, `count ${index + 1} against the one before it`).toMatchObject([{ counted: `${index + 2}`, bookQuantity: index === 0 ? '16' : `${index + 1}` }]);
  }
  const { cost } = (await stock.onlyRow(shop.warehouse)) ?? { cost: '' };
  await stock.record('goods_receipt', documentOf(shop.warehouse, [documentLine(oil, '1', '0')], { happenedAt: minutesAgo(1) }));
  expect(await stock.onlyRow(shop.warehouse), 'the next document goes on from there').toMatchObject({ quantity: '8', cost });
});
