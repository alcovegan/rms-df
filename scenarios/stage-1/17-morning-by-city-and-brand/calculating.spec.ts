import { query } from '../../support/database.js';
import { minutesTo } from '../../support/morning-system.js';
import { partOf, setId } from '../../support/parts-api.js';
import { checkPart, expect, openVenue, partsMorning, test } from '../../support/parts-system.js';
import { waitFor } from '../../support/waiting.js';

/** While the costs of one venue are being calculated, only its parts wait. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

const REFUSAL = 'scenario_parts_refusal';
const NOTHING_ABOUT_COSTS = { cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null };

/** The database refuses to write the stock of this warehouse, so its costs stay unfinished. */
function refuseCostsOf(container: string, warehouseId: string): void {
  query(
    container,
    `create schema ${REFUSAL}; create function ${REFUSAL}.refuse() returns trigger language plpgsql as
     $$ begin if coalesce(new.warehouse_id, old.warehouse_id) = '${warehouseId}' then raise exception 'the stock of the scenario is closed'; end if; return coalesce(new, old); end $$;
     create trigger scenario_parts_refusal before insert or update or delete on rms.stock_balances for each row execute function ${REFUSAL}.refuse()`,
  );
}

test('one city is being calculated: it waits, the other city and its brand tell their figures, and the group waits too', async ({ founder, trade, stock, day }) => {
  const [waiting, ready] = [await founder.city(), await founder.city()];
  const [waitingBrand, readyBrand] = [await founder.brand(), await founder.brand()];
  const own = { founder, trade, day, percent: '20' };
  const slow = await openVenue({ ...own, cityId: waiting.id, brandIds: [waitingBrand.id], sales: [[day, '1', '500'], [day, '2', '900']] });
  const quick = await openVenue({ ...own, cityId: ready.id, brandIds: [readyBrand.id], sales: [[day, '4', '1000'], [day, '1', '100']] });
  const { container } = trade;
  try {
    refuseCostsOf(container, slow.shop.warehouse.id);
    const [shift] = slow.shop.tillShifts;
    if (!shift) throw new Error('It has sold');
    // The till corrects a shift: one more receipt.
    await slow.shop.put({ ...shift, receipts: [...shift.receipts, slow.shop.receipt(minutesTo(slow.shop, `${day}T14:00:00`), slow.shop.line(slow.dish, '1', '300'))] });
    const morning = await waitFor('the new revenue is there', 30_000, async () => {
      const now = await partsMorning(stock.api);
      return partOf(now.cities, waiting.id).revenue === '1700' ? now : undefined;
    });
    for (const part of [partOf(morning.cities, waiting.id), partOf(morning.brands, setId(waitingBrand.id))]) {
      expect(part).toMatchObject({ state: 'calculating', revenue: '1700', shiftCount: 2, receiptCount: 3, ...NOTHING_ABOUT_COSTS });
      expect(part.days.at(-1)).toMatchObject({ state: 'calculating', revenue: '1700', foodCost: null, revenueWithoutCost: null, overspend: null, target: '20' });
    }
    checkPart(partOf(morning.cities, ready.id), [quick.venue], day, 'the other city does not wait');
    checkPart(partOf(morning.brands, setId(readyBrand.id)), [quick.venue], day, 'nor its brand');
    expect(partOf(morning.cities, ready.id)).toMatchObject({ state: 'calculated', cost: '500', overspend: '280' });
    expect(morning.group).toMatchObject({ state: 'calculating', ...NOTHING_ABOUT_COSTS });
    for (const parts of [morning.cities, morning.brands]) {
      expect(parts.reduce((sum, part) => sum + part.receiptCount, 0)).toBe(morning.group.receiptCount);
      expect(parts.reduce((sum, part) => sum + part.shiftCount, 0)).toBe(morning.group.shiftCount);
      expect(parts.reduce((sum, part) => sum + Number(part.revenue ?? 0), 0)).toBeCloseTo(Number(morning.group.revenue), 6);
    }
  } finally {
    query(container, `drop schema if exists ${REFUSAL} cascade`);
  }
  await slow.venue.check('calculated');
  checkPart(partOf((await partsMorning(stock.api)).cities, waiting.id), [slow.venue], day, 'calculated');
});
