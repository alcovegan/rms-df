import { query } from '../../support/database.js';
import { Shop } from '../../support/sales-system.js';
import { reviewOf } from '../../support/shortages-api.js';
import { expect, Shelf, test } from '../../support/shortages-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { refusal, said } from '../../support/stock-counts-system.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** A phone that is not sure sends the same review again, and two people look at the same list. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const AT_ONCE = 6;
const ROUNDS = 5;
const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');

function sorted(answers: readonly StatusAnswer[]): number[] {
  return answers.map(({ status }) => status).toSorted((one, other) => one - other);
}

async function twoMissing(shelf: Shelf) {
  const { shop } = shelf;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10']], 300);
  await shelf.count([[oil, '9'], [salt, '8']], 60);
  return { oil, salt };
}

function linesOf(shelf: Shelf, reviewId: string): number {
  return Number(query(shelf.shop.trade.container, `select count(*) from rms.shortage_review_lines where review_id = '${reviewId}'`));
}

test('a review that is sent again gets its first answer, whatever has happened since', async ({ shelf, trade, stock }) => {
  const { oil, salt } = await twoMissing(shelf);
  const user = await stock.user();
  const body = await shelf.review([oil, salt], user);
  const again = async (what: string) => {
    await trade.kitchen.expectNoTrace(async () => {
      const answer = await shelf.api.send(body, user);
      expect(said(answer), what).toEqual({ status: 200, body: { id: body.id } });
    });
  };
  await again('right away, although nothing of it is open any more');
  await shelf.shop.receive([[oil, '1', '100']], 200);
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2', reviewedBefore: { quantity: '1' } });
  await again('after one of them has grown');
  await shelf.check('the repetition has not reviewed what is open now');
  expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);
});

test('sent six times at once, a review is recorded once and whole', async ({ shelf, stock }) => {
  const { oil } = await twoMissing(shelf);
  const user = await stock.user();
  const open = shelf.open();
  const body = reviewOf(open);
  const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => shelf.api.send(body, user)));
  expect(sorted(answers)).toEqual(Array.from({ length: AT_ONCE }, (_answer, index) => (index < AT_ONCE - 1 ? 200 : 201)));
  for (const { body: answer } of answers) expect(answer).toEqual({ id: body.id });
  shelf.rememberReview(open, user.name);
  await shelf.expectNothing('reviewed');
  expect(linesOf(shelf, body.id)).toBe(2);
  expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);
});

test('two people at the same moment: one is recorded, the other is told that something has changed', async ({ trade, stock }) => {
  const people = [await stock.user(ANNA), await stock.user(OLGA), await stock.user(PETR)];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const shelf = new Shelf(new Shop(trade));
    const { oil } = await twoMissing(shelf);
    const open = shelf.open();
    const bodies = people.map(() => reviewOf(open));
    const answers = await Promise.all(people.map((user, index) => shelf.api.send(bodies[index], user)));
    expect(sorted(answers), `round ${round}`).toEqual([201, 409, 409]);
    for (const answer of answers.filter(({ status }) => status === 409)) expect(said(answer)).toEqual(CHANGED_MEANWHILE);
    const winner = answers.findIndex(({ status }) => status === 201);
    const entries = await shelf.api.entriesAbout(oil);
    expect(entries.map(({ userName }) => userName), 'only that one is in the journal').toEqual([people[winner]?.name]);
    expect(bodies.map(({ id }) => linesOf(shelf, id)), 'and nothing is left of the others').toEqual(bodies.map((_body, index) => (index === winner ? 2 : 0)));
  }
});

test('two people take the same two warehouses in another order: nobody waits for the other one for ever', async ({ trade, stock }) => {
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const [one, other] = [new Shelf(new Shop(trade)), new Shelf(new Shop(trade))];
    await twoMissing(one);
    await twoMissing(other);
    const both = [...one.open(), ...other.open()];
    const answers = await Promise.all([one.api.send(reviewOf(both), anna), one.api.send(reviewOf(both.toReversed()), olga)]);
    expect(sorted(answers), `round ${round}`).toEqual([201, 409]);
    expect(await one.api.of(one.shop.warehouse)).toBeUndefined();
    expect(await one.api.of(other.shop.warehouse)).toBeUndefined();
  }
});

test('two people take one of three each and one in common: whoever is second gets nothing', async ({ shelf, stock }) => {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10'], [rice, '10', '50']], 300);
  await shelf.count([[oil, '9'], [salt, '8'], [rice, '7']], 60);
  const [anna, olga] = [await stock.user(ANNA), await stock.user(OLGA)];
  const [ofOil, ofSalt, ofRice] = [shelf.openOf(oil), shelf.openOf(salt), shelf.openOf(rice)];
  const answers = await Promise.all([shelf.api.send(reviewOf([ofOil, ofSalt]), anna), shelf.api.send(reviewOf([ofSalt, ofRice]), olga)]);
  expect(sorted(answers)).toEqual([201, 409]);
  if (answers[0]?.status === 201) shelf.rememberReview([ofOil, ofSalt], anna.name);
  else shelf.rememberReview([ofSalt, ofRice], olga.name);
  await shelf.check('one of the three is still open');
  expect((await shelf.api.of(shop.warehouse))?.items).toHaveLength(1);
});

test('a late delivery at the same moment as a review: what has grown is never hidden', async ({ trade, stock }) => {
  const user = await stock.user();
  for (let round = 1; round <= ROUNDS; round += 1) {
    const shelf = new Shelf(new Shop(trade));
    const { oil } = await twoMissing(shelf);
    const open = shelf.openOf(oil);
    const [answer] = await Promise.all([shelf.api.send(reviewOf([open]), user), shelf.shop.receive([[oil, '1', '100']], 200)]);
    expect([201, 409], `round ${round}`).toContain(answer.status);
    const shown = await shelf.shown(oil);
    expect(shown.quantity).toBe('2');
    expect(shown.reviewedBefore?.quantity ?? null, 'and what was reviewed is told').toBe(answer.status === 201 ? '1' : null);
  }
});
