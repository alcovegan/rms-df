import { CLOSE_MS } from '../../support/exact-shortages.js';
import { Shop } from '../../support/sales-system.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import { fourKilograms, S4 } from '../../support/stock-counts-system.js';

/** Counts close together are one: the rule through the API, on real books. The rest of its cases is in `calculation.spec.ts`. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/** A moment so many milliseconds after another one. */
function later(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}

test('32 typed instead of 3.2, and counted again: 0.8 kg for 282.48 ₽ are missing, and nobody is told about 10 169.38', async ({ shelf }) => {
  const { chicken } = await fourKilograms(shelf.shop);
  await shelf.count([[chicken, '32']], S4.count);
  await shelf.expectNothing('28 kg too much are no shortage');

  const second = await shelf.count([[chicken, '3.2']], S4.count - 5);

  const shown = await shelf.shown(chicken);
  expect(shown).toMatchObject({ countId: second, quantity: '0.8', cost: '282.4827586207', countedAt: shelf.shop.iso(S4.count - 5), previousSurplus: null, since: { at: shelf.shop.iso(S4.opening), isFirst: true } });
  await shelf.check('the mistake is set off');
  await shelf.shop.check('and the counts themselves keep what they have found');
});

for (const [what, pause, expected] of [
  ['exactly twelve hours apart: one shortage of 0.8', CLOSE_MS, { quantity: '0.8', cost: '80', isFirst: true, previousSurplus: null }],
  ['a millisecond more: nothing is set off, and the surplus before is told', CLOSE_MS + 1, { quantity: '28.8', cost: '2880', isFirst: false, previousSurplus: { quantity: '28' } }],
] as const) {
  test(what, async ({ shelf }) => {
    const { shop } = shelf;
    const oil = await shop.goods('l');
    await shop.open([[oil, '4', '100']], hours(48));
    const first = shop.iso(hours(30));
    await shelf.count([[oil, '32']], first);
    await shelf.count([[oil, '3.2']], later(first, pause));

    const { quantity, cost, since, previousSurplus } = await shelf.shown(oil);
    expect({ quantity, cost, isFirst: since.isFirst }).toEqual({ quantity: expected.quantity, cost: expected.cost, isFirst: expected.isFirst });
    if (expected.previousSurplus === null) expect(previousSurplus).toBeNull();
    else expect(previousSurplus).toEqual({ ...expected.previousSurplus, at: first });
    await shelf.check(what);
  });
}

test('a chain goes on as long as every count is close to the one before it', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(80));
  await shelf.count([[oil, '9']], hours(60));
  await shelf.count([[oil, '7']], hours(48));
  const last = await shelf.count([[oil, '6.5']], hours(36));
  expect(await shelf.shown(oil)).toMatchObject({ countId: last, quantity: '3.5', cost: '350', since: { at: shop.iso(hours(80)), isFirst: true } });
  await shelf.count([[oil, '6']], hours(23));
  expect((await shelf.api.of(shop.warehouse))?.items.map(({ quantity, since }) => [quantity, since.at]), 'thirteen hours later another one begins').toEqual([
    ['3.5', shop.iso(hours(80))],
    ['0.5', shop.iso(hours(36))],
  ]);
  await shelf.check('a chain of three and one more');
});

test('missing in the morning and in the evening is one shortage, and found again is none', async ({ shelf }) => {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10'], [rice, '10', '50']], hours(40));
  await shelf.count([[oil, '9.7'], [salt, '6'], [rice, '9']], hours(20));
  await shelf.count([[oil, '9.5'], [salt, '10'], [rice, '11']], hours(10));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '0.5', cost: '50' });
  expect((await shelf.api.of(shop.warehouse))?.items.map(({ name }) => name), 'the salt was found again, and of the rice there is more').toEqual([oil.name]);
  await shelf.check('morning and evening');
});

test('only counts of this item in this warehouse are neighbours', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  const other = new Shelf(new Shop(trade));
  other.shop.knows([], [{ ...oil, kind: 'goods' }]);
  await shop.open([[oil, '4', '100'], [salt, '10', '10']], hours(60));
  await other.shop.open([[oil, '4', '100']], hours(60));
  await shelf.count([[oil, '32']], hours(30));
  // Between the two counts of the oil: another item here, and the oil somewhere else.
  await shelf.count([[salt, '9']], hours(20));
  await other.count([[oil, '3']], hours(20));
  await shelf.count([[oil, '3.2']], hours(10));

  expect(await shelf.shown(oil)).toMatchObject({ quantity: '28.8', previousSurplus: { quantity: '28', at: shop.iso(hours(30)) } });
  expect(await other.shown(oil)).toMatchObject({ quantity: '1', cost: '100', previousSurplus: null });
  await shelf.check('here');
  await other.check('and there');
});

test('the order of happening counts and not the order of recording', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(90));
  await shelf.count([[oil, '8']], hours(20));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2', since: { isFirst: true } });

  // A phone without a connection sends an earlier count only now.
  await shelf.count([[oil, '11']], hours(50));

  expect(await shelf.shown(oil)).toMatchObject({ quantity: '3', since: { at: shop.iso(hours(50)), isFirst: false }, previousSurplus: { quantity: '1', at: shop.iso(hours(50)) } });
  await shelf.check('the earlier count has come');
  // And one that joins both of them to one run.
  await shelf.count([[oil, '9']], hours(30));
  await shelf.check('one between them');
  await shelf.count([[oil, '9']], hours(40));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2', cost: '200', since: { at: shop.iso(hours(90)), isFirst: true }, previousSurplus: null });
  await shelf.check('a chain of four');
});

test('two counts at one moment: the one recorded later is the later one', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(20));
  await shelf.count([[oil, '32']], hours(5));
  const second = await shelf.count([[oil, '9']], hours(5));
  expect(await shelf.shown(oil)).toMatchObject({ countId: second, quantity: '1', cost: '100' });
  await shelf.check('one moment');
});

test('something is missing, and the money of the run is on the other side: the shortage stays, for 0', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(20));
  await shelf.count([[oil, '12']], hours(8));
  await shop.receive([[oil, '12', '10']], hours(7));
  await shelf.count([[oil, '21.5']], hours(6));
  // First 2 litres too much for 200, then 2.5 of 24 litres for 1320 are missing: 137.50.
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '0.5', cost: '0' });
  await shelf.check('there is no money below 0');
});

test('a long and disorderly life agrees with fractions after every step', async ({ shelf }) => {
  test.setTimeout(180_000);
  const { shop } = shelf;
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  await shop.open([[oil, '30', '100'], [salt, '30', '7.77']], hours(300));
  const delivery = await shop.receive([[oil, '7', '123.45'], [salt, '3', '9.99']], hours(200));
  const steps: readonly (() => Promise<unknown>)[] = [
    () => shelf.count([[oil, '36.5'], [salt, '32']], hours(190)),
    () => shelf.count([[oil, '35'], [salt, '33.333']], hours(179)),
    () => shelf.count([[oil, '34']], hours(100)),
    () => shelf.count([[salt, '320']], hours(99)),
    () => shelf.count([[salt, '32']], hours(98)),
    () => shop.receive([[oil, '1.111', '99.99']], hours(195)),
    () => shelf.review([oil]),
    () => shop.correct('goods_receipt', delivery, { 1: '321.09' }),
    () => shelf.count([[oil, '30'], [salt, '30']], hours(30)),
    () => shelf.count([[oil, '29.5'], [salt, '30.5']], hours(18)),
    () => shop.receive([[salt, '2', '8']], hours(97.5)),
    () => shelf.review(),
  ];
  for (const [index, step] of steps.entries()) {
    await step();
    await shelf.check(`after step ${index + 1}`);
  }
});
