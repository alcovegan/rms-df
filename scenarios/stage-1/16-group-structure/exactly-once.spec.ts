import { RECORDED_DIFFERENTLY, refusal, said } from '../../support/stock-counts-system.js';
import { ownName, type Body, type Kind } from '../../support/structure-api.js';
import { expect, type Founder, test } from '../../support/structure-system.js';

/** A phone that is not sure sends the same again, and two people correct the same. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const AT_ONCE = 6;
const ROUNDS = 5;
const CHANGED_MEANWHILE = refusal(409, 'changed_meanwhile');

/** One new body of every kind. */
async function bodies(founder: Founder): Promise<(readonly [Kind, Body])[]> {
  return [
    ['city', founder.cityBody()],
    ['brand', founder.brandBody()],
    ['legal_entity', founder.legalEntityBody()],
    ['venue', await founder.venueBody()],
    ['warehouse', await founder.warehouseBody(null)],
  ];
}

test('sent again, an addition is answered with 200 and recorded once, of every kind', async ({ founder }) => {
  for (const [kind, body] of await bodies(founder)) {
    const user = await founder.user();
    await founder.add(kind, body, user);
    await founder.expectNoTrace(async () => {
      expect(said(await founder.api.post(kind, body, user)), kind).toEqual({ status: 200, body: { id: body.id } });
    });
    expect(await founder.api.entries(body.name), kind).toHaveLength(1);
  }
});

test('the same id with something else is refused, of every kind', async ({ founder }) => {
  const user = await founder.user();
  const all = await bodies(founder);
  for (const [kind, body] of all) await founder.add(kind, body, user);
  await founder.expectNoTrace(async () => {
    for (const [kind, body] of all) expect(said(await founder.api.post(kind, { ...body, name: ownName('Иное') }, user)), kind).toEqual(RECORDED_DIFFERENTLY);
    const [, venue] = all[3] ?? ['venue', { id: '', name: '' }];
    expect(said(await founder.api.post('venue', { ...venue, address: 'ул. Другая, 1' }, user))).toEqual(RECORDED_DIFFERENTLY);
  });
});

test('sent six times at once, a venue and its warehouse are added once', async ({ founder }) => {
  const [body, user] = [await founder.venueBody(), await founder.user()];
  const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => founder.api.post('venue', body, user)));
  expect(answers.map(({ status }) => status).toSorted((one, other) => one - other)).toEqual([200, 200, 200, 200, 200, 201]);
  const { venues, warehouses } = await founder.api.structure();
  expect(venues.filter(({ id }) => id === body.id)).toHaveLength(1);
  expect(warehouses.filter(({ venueId }) => venueId === body.id)).toHaveLength(1);
  expect(await founder.api.entries(body.name)).toHaveLength(1);
});

test('a correction of a venue: asked for already, seen before, or neither', async ({ founder }) => {
  const [venue, user, city] = [await founder.venue(), await founder.user(), await founder.city()];
  const seen = { name: venue.name, address: venue.address, cityId: venue.cityId };
  const asked = { name: ownName('Новое'), address: 'ул. Новая, 2', cityId: city.id };
  const done = { status: 200, body: { id: venue.id } };
  await founder.expectNoTrace(async () => {
    expect(said(await founder.api.put('venue', venue.id, { ...seen, seen }, user)), 'nothing to change').toEqual(done);
  });
  expect(said(await founder.api.put('venue', venue.id, { ...asked, seen }, user))).toEqual(done);
  expect((await founder.api.structure()).venues.find(({ id }) => id === venue.id)).toMatchObject(asked);
  await founder.expectNoTrace(async () => {
    expect(said(await founder.api.put('venue', venue.id, { ...asked, seen }, user)), 'the answer was lost').toEqual(done);
    expect(said(await founder.api.put('venue', venue.id, { ...asked, name: ownName('Третье'), seen }, user))).toEqual(CHANGED_MEANWHILE);
    expect(said(await founder.api.put('venue', venue.id, { ...seen, seen }, user)), 'back to what was seen long ago').toEqual(CHANGED_MEANWHILE);
  });
  expect((await founder.api.entries(asked.name)).filter(({ action }) => action === 'structure_changed')).toHaveLength(1);
});

test('a correction of a city, brand, legal entity and warehouse is recorded once, and an old one is refused', async ({ founder }) => {
  const user = await founder.user();
  const umbrella = await founder.brand();
  const city = await founder.city();
  const brand = await founder.brand();
  const entity = await founder.legalEntity();
  const warehouse = await founder.add('warehouse', await founder.warehouseBody(null));
  const plain = (name: string) => (next: string) => ({ name: next, seen: { name } });
  const corrections: readonly (readonly [Kind, string, (name: string) => object])[] = [
    ['city', city.id, plain(city.name)],
    ['brand', brand.id, (name) => ({ name, umbrellaBrandId: umbrella.id, seen: { name: brand.name, umbrellaBrandId: null } })],
    ['legal_entity', entity.id, plain(entity.name)],
    ['warehouse', warehouse.id, plain(warehouse.name)],
  ];
  for (const [kind, id, body] of corrections) {
    const name = ownName('Исправлено');
    expect(said(await founder.api.put(kind, id, body(name), user)), kind).toEqual({ status: 200, body: { id } });
    await founder.expectNoTrace(async () => {
      expect(said(await founder.api.put(kind, id, body(name), user)), `${kind} again`).toEqual({ status: 200, body: { id } });
      expect(said(await founder.api.put(kind, id, body(ownName('Позже')), user)), `${kind} from an old page`).toEqual(CHANGED_MEANWHILE);
    });
    expect((await founder.api.entries(name)).filter(({ action }) => action === 'structure_changed'), kind).toHaveLength(1);
  }
  expect((await founder.api.structure()).brands.find(({ id }) => id === brand.id)?.umbrellaBrandId).toBe(umbrella.id);
});

test('two people correct one city at the same moment: one is recorded, the other one is told', async ({ founder }) => {
  const [olga, anna] = [await founder.user(), await founder.user('Анна Волкова')];
  for (let round = 1; round <= ROUNDS; round += 1) {
    const city = await founder.city();
    const names = [ownName('Первое'), ownName('Второе')];
    const answers = await Promise.all([olga, anna].map((user, index) => founder.api.put('city', city.id, { name: names[index], seen: { name: city.name } }, user)));
    expect(answers.map(({ status }) => status).toSorted((one, other) => one - other), `round ${round}`).toEqual([200, 409]);
    const winner = answers.findIndex(({ status }) => status === 200);
    expect((await founder.api.structure()).cities.find(({ id }) => id === city.id)?.name).toBe(names[winner]);
  }
});
