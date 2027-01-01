import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { query, readTables } from '../../support/database.js';
import { allowStarts } from '../../support/fixtures.js';
import { partsMorning } from '../../support/parts-system.js';
import { waitPastMidnight } from '../../support/morning-system.js';
import { DEFAULT_POINT_OF_SALE } from '../../support/sales-system.js';
import { ShiftsApi } from '../../support/shifts-api.js';
import { StockApi } from '../../support/stock-api.js';
import { expect, test } from '../../support/stock-system.js';
import type { DevSystem } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

/** The training network С and the training till that sells in all six of its venues. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

const LOAD_TIMEOUT_MS = 60_000;
const TODAYS_NUMBER = 241;

async function withGroupC(system: DevSystem): Promise<void> {
  await system.waitUntilReady();
  const { exitCode, output } = await system.runCommand('group:create', 'C');
  expect(exitCode, output).toBe(0);
}

/** Every point of sale with its venue and the warehouse it writes off from. */
function pointsOf(container: string): { readonly id: string; readonly venueId: string; readonly warehouse: string; readonly warehouses: number }[] {
  const rows = query(container, `select p.id, w.venue_id, w.name, (select count(*) from rms.warehouses o where o.venue_id = w.venue_id) from rms.points_of_sale p join rms.warehouses w on w.id = p.warehouse_id order by 1`);
  return rows.split('\n').map((row) => {
    const [id = '', venueId = '', warehouse = '', warehouses = ''] = row.split('|');
    return { id, venueId, warehouse, warehouses: Number(warehouses) };
  });
}

test('with `network` the till starts with a closed shift of yesterday in each of the six venues, each with its own number and sales', async ({ launch }) => {
  allowStarts(1);
  await waitPastMidnight();
  const system = await launch({ environment: { TRAINING_TILL_SHIFTS: 'network', TILL_POLL_SECONDS: '1' } });
  await withGroupC(system);
  const api = new StockApi(system.ports.server);
  const morning = await waitFor('all six venues have sold', LOAD_TIMEOUT_MS, async () => {
    const now = await partsMorning(api);
    return now.venues.filter(({ revenue, state }) => revenue !== null && state === 'calculated').length === 6 ? now : undefined;
  });
  expect(morning.venues.map(({ shiftCount, openShiftCount, hasTill }) => [shiftCount, openShiftCount, hasTill])).toEqual(Array.from({ length: 6 }, () => [1, 0, true]));
  expect(new Set(morning.venues.map(({ revenue }) => revenue)).size, 'different sales').toBe(6);
  expect(morning.unassigned.shiftCount).toBe(0);
  expect(morning.cities.map(({ venueIds }) => venueIds.length).toSorted((one, other) => one - other)).toEqual([1, 1, 4]);
  for (const city of morning.cities) expect(city.revenue, city.name).not.toBeNull();

  const { shifts } = await new ShiftsApi(system.ports.server).read();
  expect(shifts).toHaveLength(6);
  expect(shifts.map(({ accountingDay, closedAt }) => [accountingDay, closedAt === null])).toEqual(Array.from({ length: 6 }, () => [morning.day, false]));
  expect(new Set(shifts.map(({ number }) => number)).size).toBe(6);
  const points = pointsOf(system.databaseContainer);
  expect(points).toHaveLength(6);
  expect(new Set(points.map(({ venueId }) => venueId)).size, 'one in every venue').toBe(6);
  expect(points.find(({ warehouses }) => warehouses === 2)?.warehouse, 'in the kitchen, not in the bar').toMatch(/кухн/i);
  const soldAt = query(system.databaseContainer, 'select distinct number, point_of_sale_id from rms.shift_versions order by 1').split('\n').map((row) => row.split('|'));
  expect(new Set(soldAt.map(([, point]) => point))).toEqual(new Set(points.map(({ id }) => id)));
  expect(soldAt.find(([, point]) => point === DEFAULT_POINT_OF_SALE)?.[0], 'the one of today is where it was').toBe(String(TODAYS_NUMBER));
});

test('without the variable the till starts as before, and a group С of the version before is completed with the same tills', async ({ launch }) => {
  allowStarts(1);
  const system = await launch({ environment: { TILL_POLL_SECONDS: '1' } });
  await withGroupC(system);
  const shifts = new ShiftsApi(system.ports.server);
  await shifts.waitForShift(TODAYS_NUMBER);
  await shifts.waitUntilCalculated();
  expect((await shifts.read()).shifts.map(({ number }) => number)).toEqual([TODAYS_NUMBER]);

  const container = system.databaseContainer;
  const points = pointsOf(container);
  expect(points).toHaveLength(6);
  // The version before had one till, the first one.
  query(container, `delete from rms.points_of_sale where id <> '${DEFAULT_POINT_OF_SALE}'`);
  const kept = /\.(cities|brands|legal_entities|venues|venue_brands|warehouses|users|stock_items|dishes|recipes|documents|document_lines)$/;
  const tables = () => Object.entries(readTables(container)).filter(([name]) => kept.test(name));
  const before = tables();
  const { exitCode, output } = await system.runCommand('group:create', 'C');
  expect(exitCode, output).toBe(0);
  expect(pointsOf(container)).toEqual(points);
  expect(tables(), 'the group stays as it was').toEqual(before);
});

test('the README of the till and `.env.example` tell about `network`', async ({ checkout }) => {
  const read = (path: string) => readFileSync(join(checkout.directory, path), 'utf8');
  expect(read('apps/training-till/README.md')).toMatch(/TRAINING_TILL_SHIFTS[\s\S]{0,300}network|network[\s\S]{0,300}TRAINING_TILL_SHIFTS/);
  expect(read('.env.example')).toMatch(/network[\s\S]{0,200}TRAINING_TILL_SHIFTS=|TRAINING_TILL_SHIFTS=[\s\S]{0,200}network/);
});
