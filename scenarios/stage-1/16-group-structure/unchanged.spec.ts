import { minutesTo, simpleShop, Venue } from '../../support/morning-system.js';
import { ownName } from '../../support/structure-api.js';
import { expect, test } from '../../support/structure-system.js';

/** New names change what is read and no figure. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('renaming a venue, its warehouse and its city changes no figure of the morning or the stock', async ({ founder, trade, stock, morning, day }) => {
  const venue = new Venue(trade);
  const { shop, dish } = await simpleShop(venue, day);
  await venue.plan('20');
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '3'))]));
  const figures = async () => {
    const own = (await morning.morning()).venues.find(({ id }) => id === venue.id);
    if (!own) throw new Error('The venue is on the morning screen');
    const { name: _name, city: _city, causes: _causes, ...rest } = own;
    return { rest, stock: await stock.api.stock(shop.warehouse) };
  };
  const before = await figures();
  const user = await founder.user();
  const structure = await founder.api.structure();
  const entry = structure.venues.find(({ id }) => id === venue.id);
  if (!entry) throw new Error('The venue is in the structure');
  const seen = { name: entry.name, address: entry.address, cityId: entry.cityId };
  const [name, warehouseName, city] = [ownName('Переименовано'), ownName('Кухня'), await founder.city()];
  expect((await founder.api.put('venue', venue.id, { name, address: entry.address, cityId: city.id, seen }, user)).status).toBe(200);
  expect((await founder.api.put('warehouse', shop.warehouse.id, { name: warehouseName, seen: { name: shop.warehouse.name } }, user)).status).toBe(200);
  expect(await figures()).toEqual(before);
  expect((await morning.morning()).venues.find(({ id }) => id === venue.id)).toMatchObject({ name, city: city.name });
  expect(await stock.api.warehouses()).toContainEqual(expect.objectContaining({ id: shop.warehouse.id, name: warehouseName }));
  expect(JSON.stringify((await morning.askDay(venue.id, day)).body), 'in the days before too').toContain(name);
});
