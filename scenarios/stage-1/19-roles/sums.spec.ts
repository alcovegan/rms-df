import { Access } from '../../support/access.js';
import { figuresIn } from '../../support/morning-system.js';
import { readPartsMorning, type PartsMorning } from '../../support/parts-api.js';
import { expect, test } from '../../support/roles-system.js';

/** Every sum, list and chart of the morning is made of the venues in scope alone. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

async function morningOf(access: Access, token: string): Promise<PartsMorning> {
  const { status, body } = await access.call('GET', '/api/morning', { token });
  return readPartsMorning({ status, body, durationMs: 0 });
}

/** Of a day without a shift several venues together have no target, as before this ticket: nobody has spent anything then. */
function daysOf(days: PartsMorning['venues'][number]['days']) {
  return days.map(({ target, ...day }) => (day.revenue === null ? day : { ...day, target }));
}

const idsOf = (all: readonly { readonly id: string }[]) => all.map(({ id }) => id).toSorted();

test('the morning of a manager is the row of the venue as the owner sees it, every figure and every day', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const [all, own] = [await morningOf(access, await access.owner()), await morningOf(access, world.manager.token)];
  const row = all.venues.find(({ id }) => id === world.a1.venue.id);
  if (!row) throw new Error('The owner sees the venue');
  expect(figuresIn(row).revenue, 'the figures are those of the world').toBe(world.a1.revenue);
  expect(own.venues).toEqual([row]);
  expect(figuresIn(own.group)).toEqual(figuresIn(row));
  expect(own.group.target).toBe(row.target);
  expect(own.cities.map(({ venueIds }) => venueIds)).toEqual([[row.id]]);
  expect(daysOf(own.cities[0]?.days ?? [])).toEqual(daysOf(row.days));
  expect(row.days.filter(({ revenue }) => revenue !== null).length).toBeGreaterThan(0);
  expect(own.brands.flatMap(({ venueIds }) => venueIds)).toEqual([row.id]);
  expect(own.unassigned.shiftCount).toBe(0);
});

test('the morning of the chef of a city is that city as the owner sees it, with both of its venues', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const [all, own] = [await morningOf(access, await access.owner()), await morningOf(access, world.chef.token)];
  const city = all.cities.find(({ id }) => id === world.a1.city.id);
  if (!city) throw new Error('The owner sees the city');
  expect(idsOf(own.venues)).toEqual([world.a1.venue.id, world.a2.venue.id].toSorted());
  expect(own.cities).toHaveLength(1);
  expect(own.cities[0]).toMatchObject({ id: city.id, target: city.target });
  expect(figuresIn(own.group)).toEqual(figuresIn(city));
  expect(own.group.target).toBe(city.target);
  expect(figuresIn(own.cities[0] ?? own.group)).toEqual(figuresIn(city));
  expect(own.cities[0]?.days).toEqual(city.days);
  expect(own.unassigned.shiftCount).toBe(0);
});

test('the day of the own venue, its shift, stock and receipt are the same for the manager as for the owner', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const ask = async (token: string, path: string) => {
    const { status, body, text } = await access.call('GET', path, { token });
    expect(status, text).toBe(200);
    return body;
  };
  const owner = await access.owner();
  const paths = [`/api/venues/${world.a1.venue.id}/days/${world.day}`, `/api/shifts/${world.a1.shiftId}`, `/api/warehouses/${world.a1.warehouse.id}/stock`, `/api/documents/${world.a1.receiptId}`];
  for (const path of paths) expect.soft(await ask(world.manager.token, path), path).toEqual(await ask(owner, path));
});
