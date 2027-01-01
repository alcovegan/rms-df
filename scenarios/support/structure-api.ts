import { randomBytes, randomUUID } from 'node:crypto';

import { type Mapping, mappingOf, parseObjects } from './json.js';
import { actorHeaders, readerHeaders } from './sessions.js';
import { requestStatus, type StatusAnswer } from './status-api.js';
import { list, type Named, STRUCTURE_ADDED, STRUCTURE_CHANGED, text, type User } from './stock-api.js';

/** Ticket 16: the structure of the group. */
export type Kind = 'city' | 'brand' | 'legal_entity' | 'venue' | 'warehouse';
export const PATHS: Readonly<Record<Kind, string>> = {
  city: '/api/cities',
  brand: '/api/brands',
  legal_entity: '/api/legal-entities',
  venue: '/api/venues',
  warehouse: '/api/warehouses',
};

export interface Brand extends Named {
  readonly umbrellaBrandId: string | null;
}
export interface VenueEntry extends Named {
  readonly cityId: string;
  readonly address: string;
  readonly brandIds: readonly string[];
}
export interface WarehouseEntry extends Named {
  readonly venueId: string | null;
  readonly legalEntityId: string;
}
export interface Structure {
  readonly cities: readonly Named[];
  readonly brands: readonly Brand[];
  readonly legalEntities: readonly Named[];
  readonly venues: readonly VenueEntry[];
  readonly warehouses: readonly WarehouseEntry[];
}

export interface Body {
  readonly id: string;
  readonly name: string;
}
export interface BrandBody extends Body {
  readonly umbrellaBrandId: string | null;
}
export interface VenueBody extends Body {
  readonly cityId: string;
  readonly address: string;
  readonly brandIds: readonly string[];
  readonly warehouse: Body & { readonly legalEntityId: string };
}
export interface WarehouseBody extends Body {
  readonly venueId: string | null;
  readonly legalEntityId: string;
}

/**
 * Ids that sort after those of group M and of the warehouses that other scenarios add: some of them copy the first row of a
 * table, and that must not become one of these.
 */
export function newId(): string {
  return `ff${randomUUID().slice(2)}`;
}

/** A name that nobody else has, with a «ё» in it. It ends with a letter. */
export function ownName(word: string): string {
  return `${word} ${randomBytes(4).toString('hex')} Берёзовая`;
}

/** The same name as people may type it too: other letters, «е» for «ё», spaces around and between. */
export function spellingsOf(name: string): string[] {
  const words = name.split(' ');
  return [name.toUpperCase(), name.toLowerCase(), name.replaceAll('ё', 'е').replaceAll('Ё', 'Е'), `  ${name}  `, words.join('   '), ` ${words.join('  ').toUpperCase().replaceAll('Ё', 'Е')} `];
}

export class StructureApi {
  readonly #origin: string;

  constructor(serverPort: number) {
    this.#origin = `http://127.0.0.1:${serverPort}`;
  }

  async ask(path: string): Promise<StatusAnswer> {
    return requestStatus(`${this.#origin}${path}`, { headers: await readerHeaders(this.#origin) });
  }

  async #send(method: 'POST' | 'PUT', path: string, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    const own = await actorHeaders(this.#origin, user);
    return requestStatus(`${this.#origin}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...own },
      body: JSON.stringify(body),
    });
  }

  post(kind: Kind, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#send('POST', PATHS[kind], body, user);
  }

  put(kind: Kind, id: string, body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#send('PUT', `${PATHS[kind]}/${id}`, body, user);
  }

  async structure(): Promise<Structure> {
    const answer = await this.ask('/api/structure');
    const named = (source: Mapping) => ({ id: text(source, 'id'), name: text(source, 'name') });
    const orNull = (source: Mapping, name: string) => (source[name] === null ? null : text(source, name));
    return {
      cities: list(answer, 'cities').map(named),
      brands: list(answer, 'brands').map((source) => ({ ...named(source), umbrellaBrandId: orNull(source, 'umbrellaBrandId') })),
      legalEntities: list(answer, 'legalEntities').map(named),
      venues: list(answer, 'venues').map((source) => ({
        ...named(source),
        cityId: text(source, 'cityId'),
        address: text(source, 'address'),
        brandIds: Array.isArray(source['brandIds']) ? source['brandIds'].map(String) : [],
      })),
      warehouses: list(answer, 'warehouses').map((source) => ({ ...named(source), venueId: orNull(source, 'venueId'), legalEntityId: text(source, 'legalEntityId') })),
    };
  }

  /** The entries of the journal about the structure whose content names one of these, the newest first. */
  async entries(...names: readonly string[]): Promise<{ readonly action: string; readonly userName: string; readonly content: Mapping; readonly entry: Mapping }[]> {
    const all = list(await this.ask('/api/audit-log'), 'entries').filter(({ action }) => action === STRUCTURE_ADDED || action === STRUCTURE_CHANGED);
    return all
      .filter((entry) => names.some((name) => JSON.stringify(entry).includes(JSON.stringify(name))))
      .map((entry) => ({
        action: text(entry, 'action'),
        userName: text(entry, 'userName'),
        // The other entries carry their content next to who and when.
        content: 'content' in entry ? mappingOf(entry['content']) : entry,
        entry,
      }));
  }
}

export function objectsOf(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

export type Person = Pick<User, 'id' | 'name'>;
