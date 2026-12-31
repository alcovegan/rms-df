import { expect } from '@playwright/test';

import { countRows } from './database.js';
import { test as base } from './morning-system.js';
import { answerText } from './kitchen-system.js';
import { newId, ownName, type Person, StructureApi, type Body, type BrandBody, type Kind, type VenueBody, type WarehouseBody } from './structure-api.js';
import { OLGA, type StockSystem } from './stock-system.js';

export { expect } from '@playwright/test';

/** Adds to the structure of one running system, always things of its own. */
export class Founder {
  readonly stock: StockSystem;
  readonly api: StructureApi;

  constructor(stock: StockSystem) {
    this.stock = stock;
    this.api = new StructureApi(stock.system.ports.server);
  }

  user(name = OLGA): Promise<Person> {
    return this.stock.user(name);
  }

  /** Records and expects a new entry. */
  async add<B extends Body>(kind: Kind, body: B, user?: Person): Promise<B> {
    const answer = await this.api.post(kind, body, user ?? (await this.user()));
    if (answer.status !== 201) throw new Error(`The ${kind} "${body.name}" was not added, ${answerText(answer)}`);
    expect(answer.body).toEqual({ id: body.id });
    return body;
  }

  cityBody(name = ownName('Город')): Body {
    return { id: newId(), name };
  }
  brandBody(name = ownName('Бренд'), umbrellaBrandId: string | null = null): BrandBody {
    return { id: newId(), name, umbrellaBrandId };
  }
  legalEntityBody(name = ownName('ООО')): Body {
    return { id: newId(), name };
  }
  city(name?: string): Promise<Body> {
    return this.add('city', this.cityBody(name));
  }
  brand(name?: string, umbrellaBrandId: string | null = null): Promise<BrandBody> {
    return this.add('brand', this.brandBody(name, umbrellaBrandId));
  }
  legalEntity(name?: string): Promise<Body> {
    return this.add('legal_entity', this.legalEntityBody(name));
  }

  /** A venue with everything it needs, each part new unless given. */
  async venueBody(changes: Partial<VenueBody> = {}): Promise<VenueBody> {
    const cityId = changes.cityId ?? (await this.city()).id;
    const brandIds = changes.brandIds ?? [(await this.brand()).id];
    const legalEntityId = changes.warehouse?.legalEntityId ?? (await this.legalEntity()).id;
    const name = changes.name ?? ownName('Кафе');
    return { id: newId(), name, cityId, address: 'ул. Лесная, 7', brandIds, warehouse: { id: newId(), name: `Склад ${name}`, legalEntityId }, ...changes };
  }
  async venue(changes: Partial<VenueBody> = {}): Promise<VenueBody> {
    return this.add('venue', await this.venueBody(changes));
  }
  async warehouseBody(venueId: string | null, changes: Partial<WarehouseBody> = {}): Promise<WarehouseBody> {
    const legalEntityId = changes.legalEntityId ?? (await this.legalEntity()).id;
    return { id: newId(), name: ownName('Бар'), venueId, legalEntityId, ...changes };
  }

  /** Nothing is written by `action`: not a row in any table, not an entry of the journal. */
  async expectNoTrace(action: () => Promise<unknown>): Promise<void> {
    const count = () => [...countRows(this.stock.container)].filter(([table]) => !/till|shift|cost|sale/.test(table));
    const structure = await this.api.structure();
    const before = count();
    await action();
    expect(count()).toEqual(before);
    expect(await this.api.structure()).toEqual(structure);
  }
}

export const test = base.extend<{ readonly founder: Founder }>({
  founder: async ({ stock }, use) => {
    await use(new Founder(stock));
  },
});
