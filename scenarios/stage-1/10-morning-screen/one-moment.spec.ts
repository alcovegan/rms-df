import { query, queryInBackground } from '../../support/database.js';
import { dayAfter } from '../../support/kitchen-api.js';
import type { MorningApi } from '../../support/morning-api.js';
import { expect, sellCaesar, test, type Venue, venueOf } from '../../support/morning-system.js';
import { waitFor } from '../../support/waiting.js';

/**
 * Everything of one answer belongs to one moment. The scenario holds one table after the other for half a second and then
 * changes names, prices, costs, the revenue and the target in one transaction. Whoever reads the tables one by one without
 * a common moment gets a part from before and a part from after.
 */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const HELD_SECONDS = 0.6;
const TABLES = ['venues', 'warehouses', 'points_of_sale', 'food_cost_targets', 'shift_versions', 'shift_costs', 'costed_sales', 'sale_lines', 'stock_items', 'documents', 'document_versions', 'document_lines', 'dishes', 'users'] as const;

interface Sides {
  /** What makes the change, and what takes it back. */
  readonly there: string;
  readonly back: string;
}

/** Every answer about the venue, without what the exchange with the till says. */
async function readAll(api: MorningApi, venue: Venue, day: string): Promise<readonly unknown[]> {
  return Promise.all([api.morning().then((morning) => venueOf(morning, venue)), api.venueDay(venue.id, day)]);
}

test('while names, prices, costs and the target change, every answer is from before or from after, never a mixture', async ({ venue, day, morning, stock, trade }) => {
  const { chicken, opening } = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00`, isOneReceipt: true });
  await venue.plan('13');
  await venue.check('at first');
  const { container } = trade;
  const { shifts } = await morning.venueDay(venue.id, day);
  const shiftId = shifts[0]?.id ?? '';
  const change = (name: string, price: number, more: number, percent: number): string => `
    update rms.venues set name = '${venue.name}${name}' where id = '${venue.id}';
    update rms.stock_items set name = '${chicken.name}${name}' where id = '${chicken.id}';
    update rms.document_lines set price = ${price} where stock_item_id = '${chicken.id}' and document_version_id in (select id from rms.document_versions where document_id = '${opening}');
    update rms.costed_sales set cost = cost + ${more}, sum = sum + ${more}, costs = json_build_array((costs->>0)::numeric + ${more}, costs->>1) where shift_id = '${shiftId}';
    update rms.costed_sales set costs = json_build_array(costs->>0, costs->>1) where shift_id = '${shiftId}';
    update rms.shift_costs set cost = cost + ${more} where shift_id = '${shiftId}';
    update rms.sale_lines set sum = sum + ${more} where shift_version_id in (select id from rms.shift_versions where shift_id = '${shiftId}');
    update rms.shift_versions set total = total + ${more} where shift_id = '${shiftId}';
    update rms.food_cost_targets set percent = ${percent} where venue_id = '${venue.id}';`;
  const { there, back }: Sides = { there: change(' сегодня', 300, 100, 11), back: change('', 340, -100, 13) };

  // The till would set its own sums right again, so RMS does not get in for a while.
  await stock.till.configure({ licensePlaces: 1 });
  const token = await waitFor('the scenario takes the only place', 20_000, () => stock.till.tryToTakePlace());
  try {
    const before = await readAll(morning, venue, day);
    query(container, `begin; ${there} commit`);
    const after = await readAll(morning, venue, day);
    query(container, `begin; ${back} commit`);
    expect(await readAll(morning, venue, day), 'there and back').toEqual(before);
    for (const [index, one] of before.entries()) expect(after[index]).not.toEqual(one);

    for (const table of TABLES) {
      for (const [side, sql, from, to] of [['there', there, before, after], ['back', back, after, before]] as const) {
        const held = queryInBackground(container, `begin; lock table rms.${table} in access exclusive mode; select pg_sleep(${HELD_SECONDS}); ${sql} commit`);
        await waitFor(`${table} is held`, 5_000, () => (query(container, `select count(*) from pg_locks where relation = 'rms.${table}'::regclass and mode = 'AccessExclusiveLock' and granted`) === '1' ? true : undefined));
        const answers = await readAll(morning, venue, day);
        await held;
        for (const [index, answer] of answers.entries()) {
          const isWhole = [from[index], to[index]].some((whole) => JSON.stringify(whole) === JSON.stringify(answer));
          expect.soft(isWhole, `${side}, while ${table} was held, address ${index}: ${JSON.stringify(answer).slice(0, 700)}`).toBe(true);
        }
      }
    }
  } finally {
    await stock.till.logOut(token);
  }
  await venue.check('everything is as it was');
});
