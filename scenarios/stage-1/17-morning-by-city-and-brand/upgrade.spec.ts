import { query, readRows, type Row } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { SAUCE } from '../../support/kitchen-system.js';
import { figuresIn, venueOf, waitPastMidnight } from '../../support/morning-system.js';
import { addRows, copyRows, prepareOldDatabase } from '../../support/old-database.js';
import { setId } from '../../support/parts-api.js';
import { partsMorning } from '../../support/parts-system.js';
import { CAESAR, DEFAULT_POINT_OF_SALE, PIZZA_WAREHOUSE } from '../../support/sales-system.js';
import { CHICKEN, expect, OLGA, StockSystem, test } from '../../support/stock-system.js';
import { createProjectName, findFreePorts } from '../../support/system.js';
import { momentOf } from '../../support/training-shifts.js';

/** A database as ticket 16 has left it. This ticket brings no migration, and no figure may change. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const MIGRATIONS_OF_TICKET_16 = 14;
const ZONE = 'Europe/Moscow';
const GROUP_TABLES = ['legal_entities', 'cities', 'brands', 'venues', 'venue_brands', 'warehouses', 'users', 'stock_items', 'dishes', 'dish_prices', 'points_of_sale', 'dish_matches', 'recipes', 'recipe_ingredients', 'suppliers', 'agreed_prices'].map((name) => `rms.${name}`);
const PIZZA = { id: '019b7000-0000-7000-8000-000000000301', name: 'Пицца на Речной' };
const id = (number: number) => `01990000-0000-4000-8000-0000000017${number}`;

function isOfGroup(row: Row): boolean {
  const own = row['id'] ?? row['recipe_id'] ?? row['dish_id'] ?? row['venue_id'];
  return String(own).startsWith('019b7000-') || own === DEFAULT_POINT_OF_SALE;
}

const utc = (day: string, time: string) => new Date(momentOf(`${day}T${time}`)).toISOString();

/** 5 kg of chicken at 340, 2 kg of sauce at 300, a target of 13 % and ten portions of Caesar at 450 yesterday. */
function writeDays(container: string, day: string): void {
  const [warehouse] = readRows(container, 'rms.warehouses').filter(({ name }) => name === PIZZA_WAREHOUSE);
  const [author] = readRows(container, 'rms.users').filter(({ name }) => name === OLGA);
  const items = new Map(readRows(container, 'rms.stock_items').map((row) => [row['name'], row['id']]));
  const [opening, shift, version] = [id(11), id(21), id(22)];
  const happenedAt = utc(dayAfter(day, -40), '10:00:00');
  addRows(container, 'rms.documents', [{ id: opening, kind: 'stocktake' }]);
  addRows(container, 'rms.document_versions', [{ id: opening, document_id: opening, version: 1, warehouse_id: warehouse?.['id'], author_id: author?.['id'], answered_stock: [], happened_at: happenedAt, recorded_at: happenedAt, is_off_agreement: false }]);
  addRows(container, 'rms.document_lines', [[CHICKEN, 5, 340], [SAUCE, 2, 300]].map(([name, quantity, price], index) => ({ document_version_id: opening, line_number: index + 1, stock_item_id: items.get(String(name)), quantity, price })));
  addRows(container, 'rms.food_cost_targets', [{ id: id(31), venue_id: PIZZA.id, percent: 13, valid_from: day, author_id: author?.['id'] }]);
  addRows(container, 'rms.shifts', [{ id: shift, till_shift_id: 'смена-до-обновления' }]);
  addRows(container, 'rms.shift_versions', [{ id: version, shift_id: shift, version: 1, loaded_at: utc(day, '23:31:00'), number: 241, accounting_day: day, opened_at: utc(day, '09:00:00'), closed_at: utc(day, '23:30:00'), point_of_sale_id: DEFAULT_POINT_OF_SALE, receipt_count: 10, total: 4500 }]);
  addRows(container, 'rms.sale_lines', Array.from({ length: 10 }, (_receipt, index) => ({ shift_version_id: version, receipt_number: index + 1, dish_code: CAESAR.code, dish_name: CAESAR.name, quantity: 1, sum: 450, sold_at: utc(day, `${10 + index}:15:00`) })));
  addRows(container, 'rms.till_exchange', [{ is_only_row: true, last_success_at: utc(day, '23:31:00') }]);
}

test('after the update the venue and the group tell the same figures, and the only city tells those of the group', async ({ checkout, launch, stock }) => {
  allowStarts(1);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  await waitPastMidnight();
  const day = query(stock.container, `select ((now() at time zone '${ZONE}')::date - 1)::text`);
  const [project, ports] = [createProjectName(), await findFreePorts()];
  await prepareOldDatabase({
    directory: checkout.directory,
    project,
    port: ports.database,
    migrations: MIGRATIONS_OF_TICKET_16,
    fill: (container) => {
      for (const table of GROUP_TABLES) copyRows(stock.container, container, table, isOfGroup);
      writeDays(container, day);
    },
  });
  const system = await launch({ project, ports, environment: { TRAINING_TILL_SHIFTS: 'none', TILL_POLL_SECONDS: '1', TILL_TIME_ZONE: ZONE } });
  await system.waitUntilReady();
  const old = new StockSystem(system, connectTill(ports, checkout.directory), {});
  await old.shifts.waitUntilCalculated();
  const morning = await partsMorning(old.api);
  // 10 * (0.15 * 340 + 0.03 * 300) = 600 of 4500, and 585 were planned.
  const figures = { state: 'calculated', shiftCount: 1, openShiftCount: 0, receiptCount: 10, revenue: '4500', comparedRevenue: null, cost: '600', foodCost: '13.3', revenueWithoutCost: '0', overspend: '15', deviation: '0.3' };
  expect(morning.day).toBe(day);
  expect(figuresIn(venueOf(morning, PIZZA))).toEqual(figures);
  expect(figuresIn(morning.group)).toEqual(figures);
  expect(morning.group.target).toBe('13');
  const [city] = morning.cities;
  expect(morning.cities).toHaveLength(1);
  expect(city && { ...figuresIn(city), target: city.target }).toEqual({ ...figures, target: '13' });
  expect(city?.days).toEqual(morning.days);
  const pizzaBrand = query(system.databaseContainer, `select brand_id from rms.venue_brands where venue_id = '${PIZZA.id}'`);
  const brand = morning.brands.find((part) => part.id === setId(pizzaBrand));
  expect(brand && figuresIn(brand)).toEqual(figures);
});
