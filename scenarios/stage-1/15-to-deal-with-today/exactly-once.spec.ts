import { query } from '../../support/database.js';
import { Shop } from '../../support/sales-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { refusal, said } from '../../support/stock-counts-system.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';
import { Desk, expect, test } from '../../support/to-deal-with-system.js';

/** A phone that is not sure sends the same review again, and two people look at the same list. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const AT_ONCE = 6;
const ROUNDS = 5;
const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');

function sorted(answers: readonly StatusAnswer[]): number[] {
  return answers.map(({ status }) => status).toSorted((one, other) => one - other);
}

function linesOf({ shop }: Desk, reviewId: string): number {
  return Number(query(shop.trade.container, `select count(*) from rms.price_rise_review_lines where review_id = '${reviewId}'`));
}

test('a review that is sent again gets its first answer, whatever has happened since', async ({ desk, trade, stock }) => {
  const [oil, salt] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['100', '120'])];
  const user = await stock.user();
  const body = await desk.review([oil, salt], user);
  const again = (what: string) =>
    trade.kitchen.expectNoTrace(async () => {
      expect(said(await desk.api.send(body, user)), what).toEqual({ status: 200, body: { id: body.id } });
    });
  await again('right away, although nothing of it is open any more');
  await desk.shop.receive([[oil, '10', '150']], 10);
  await again('after one of them has become dearer once more');
  await desk.check('the repetition has not reviewed what is open now');
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
});

test('sent six times at once, a review is recorded once and whole', async ({ desk, stock }) => {
  const [oil] = [await desk.item(['100', '120'], '10', 'l'), await desk.item(['100', '120'])];
  const user = await stock.user();
  const { priceRises } = await desk.shown();
  const body = riseReviewOf(priceRises);
  const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => desk.api.send(body, user)));
  expect(sorted(answers)).toEqual(Array.from({ length: AT_ONCE }, (_answer, index) => (index < AT_ONCE - 1 ? 200 : 201)));
  for (const { body: answer } of answers) expect(answer).toEqual({ id: body.id });
  desk.rememberReview(priceRises);
  await desk.expectNothing('reviewed');
  expect(linesOf(desk, body.id)).toBe(2);
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
});

test('three people at the same moment: one is recorded, the others are told that something has changed', async ({ trade, stock, morning: _morning }) => {
  const people = [await stock.user(ANNA), await stock.user(OLGA), await stock.user(PETR)];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const desk = new Desk(new Shop(trade));
    const oil = await desk.item(['100', '120'], '10', 'l');
    const { priceRises } = await desk.shown();
    const bodies = people.map(() => riseReviewOf(priceRises));
    const answers = await Promise.all(people.map((user, index) => desk.api.send(bodies[index], user)));
    expect(sorted(answers), `round ${round}`).toEqual([201, 409, 409]);
    for (const answer of answers.filter(({ status }) => status === 409)) expect(said(answer)).toEqual(CHANGED_MEANWHILE);
    const winner = answers.findIndex(({ status }) => status === 201);
    expect((await desk.api.entriesAbout(oil)).map(({ userName }) => userName), 'only that one is in the journal').toEqual([people[winner]?.name]);
    expect(bodies.map(({ id }) => linesOf(desk, id)), 'and nothing is left of the others').toEqual(bodies.map((_body, index) => (index === winner ? 1 : 0)));
  }
});

test('two people take the same two warehouses in another order: nobody waits for the other one for ever', async ({ trade, stock, morning: _morning }) => {
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const desks = [new Desk(new Shop(trade)), new Desk(new Shop(trade))];
    const both = [];
    for (const desk of desks) {
      const item = await desk.item(['100', '120']);
      both.push(await desk.shownRise(item));
    }
    const [api] = desks.map((desk) => desk.api);
    if (!api) throw new Error('Two of them');
    const answers = await Promise.all([api.send(riseReviewOf(both), anna), api.send(riseReviewOf(both.toReversed()), olga)]);
    expect(sorted(answers), `round ${round}`).toEqual([201, 409]);
    for (const [index, desk] of desks.entries()) {
      desk.rememberReview(both.slice(index, index + 1));
      await desk.expectNothing(`round ${round}, warehouse ${index + 1}`);
    }
  }
});

test('a dearer receipt at the same moment as a review is never hidden', async ({ trade, stock, morning: _morning }) => {
  const user = await stock.user();
  for (let round = 1; round <= ROUNDS; round += 1) {
    const desk = new Desk(new Shop(trade));
    const oil = await desk.item(['100', '120'], '10', 'l');
    const { priceRises } = await desk.shown();
    const [answer] = await Promise.all([desk.api.send(riseReviewOf(priceRises), user), desk.shop.receive([[oil, '10', '150']], 10)]);
    expect([201, 409], `round ${round}`).toContain(answer.status);
    if (answer.status === 201) desk.rememberReview(priceRises);
    expect(Number((await desk.shownRise(oil)).earlierPrice), 'compared with what was reviewed').toBe(answer.status === 201 ? 120 : 100);
    await desk.check(`round ${round}`);
  }
});
