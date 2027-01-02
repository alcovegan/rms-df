import { dumpDatabase, query, readTables, type Row, type Tables } from '../../support/database.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import { mappingOf } from '../../support/json.js';
import { dismissGuest, readerHeaders } from '../../support/sessions.js';
import { requestStatus } from '../../support/status-api.js';
import type { DevSystem } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

const VENUES = 3;
const BRANDS_OF_VENUES = 3;
const FIRST_POLL_TIMEOUT_MS = 30_000;

test.describe.configure({ mode: 'default' });

/**
 * RMS asks the training till as soon as it starts and writes down the shift, so that a late first answer could look like
 * a part of the group. Before ticket 03 there is no such address and nothing to wait for.
 */
async function waitForFirstPoll(system: DevSystem): Promise<void> {
  await waitFor('RMS has asked the till for the first time', FIRST_POLL_TIMEOUT_MS, async () => {
    const url = `http://127.0.0.1:${system.ports.server}/api/shifts`;
    const { status, body } = await requestStatus(url, { headers: await readerHeaders(url) });
    if (status === 404) return true;
    const { state } = mappingOf(mappingOf(body)['exchange']);
    return status === 200 && state !== 'waiting' ? true : undefined;
  });
  dismissGuest(system.project);
}

async function createGroup(system: DevSystem): Promise<Tables> {
  await waitForFirstPoll(system);
  const before = readTables(system.databaseContainer);
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
  const after = readTables(system.databaseContainer);
  // Only what the command has written: the journal of migrations may keep the time of the migration.
  return Object.fromEntries(
    Object.entries(after)
      .filter(([name, rows]) => JSON.stringify(rows) !== JSON.stringify(before[name]))
      .map(([name, rows]) => [name, comparable(name, rows, after)]),
  );
}

/** What one run of the command cannot have in common with another. */
function comparable(name: string, rows: readonly Row[], tables: Tables): readonly Row[] {
  // A password is hashed with a salt of its own and at its own time (ticket 18): only whose it is can be the same.
  if (name === 'rms.user_passwords') return rows.map(({ password_hash: _hash, set_at: _at, ...row }) => row);
  // A role has an id of its own (ticket 19): its places are told by whose role it is, and the order must not follow the ids.
  const inOrder = (all: readonly Row[]) => all.toSorted((one, other) => JSON.stringify(one).localeCompare(JSON.stringify(other)));
  if (name === 'rms.user_roles') return inOrder(rows.map(({ id: _id, ...row }) => row));
  if (name !== 'rms.user_role_cities' && name !== 'rms.user_role_venues') return rows;
  const whose = new Map(tables['rms.user_roles']?.map((role) => [role['id'], role['user_id']]));
  return inOrder(rows.map(({ role_id: role, ...row }) => ({ ...row, whose: whose.get(role) })));
}

/** The table named after a term of the glossary, in singular or plural. */
function tableNamed(tables: Tables, ...names: string[]): string {
  const [table, ...others] = Object.keys(tables).filter((name) => names.includes(name.split('.').at(-1) ?? ''));
  if (!table || others.length > 0) {
    throw new Error(`Expected a table ${names.join(' or ')} among ${Object.keys(tables).join(', ')}`);
  }
  return table;
}

function rowsOf(tables: Tables, ...names: string[]): readonly Row[] {
  return tables[tableNamed(tables, ...names)] ?? [];
}

function column(rows: readonly Row[], pattern: RegExp): unknown[] {
  const name = Object.keys(rows[0] ?? {}).find((candidate) => pattern.test(candidate));
  if (!name) throw new Error(`Expected a column ${pattern.source} among ${Object.keys(rows[0] ?? {}).join(', ')}`);
  return rows.map((row) => row[name]);
}

const VENUE_ID = /^venue_id$/;
const BRAND_ID = /^brand_id$/;
const LEGAL_ENTITY_ID = /^legal_entity_id$/;
const DATE = /^\d{4}-\d{2}-\d{2}/;

function hasColumns(rows: readonly Row[], ...patterns: RegExp[]): boolean {
  const names = Object.keys(rows[0] ?? {});
  return patterns.every((pattern) => names.some((name) => pattern.test(name)));
}

/** Links that act from a date, see `docs/adr/0002`. */
function datedLinks(tables: Tables, one: RegExp, other: RegExp): readonly Row[] {
  const links = Object.values(tables).filter((rows) => hasColumns(rows, one, other));
  expect(links, `one table links ${one.source} and ${other.source}`).toHaveLength(1);
  const rows = links[0] ?? [];
  for (const row of rows) {
    const dates = Object.values(row).filter((value) => typeof value === 'string' && DATE.test(value));
    expect(dates, `the link has a date: ${JSON.stringify(row)}`).not.toEqual([]);
  }
  return rows;
}

test('group M has the structure from the product description and is the same on every clean database', async ({
  launch,
}) => {
  allowStarts(2);
  // Without a shift: RMS calculates its costs as soon as there are dishes, and that would look like a part of the group.
  const environment = { TRAINING_TILL_SHIFTS: 'none' };
  const first = await launch({ environment });
  await first.waitUntilReady();

  const group = await createGroup(first);

  await test.step('3 venues in one city, two of them at one address', () => {
    const venues = rowsOf(group, 'venue', 'venues');
    expect(venues).toHaveLength(VENUES);
    expect(new Set(column(venues, /city/)).size).toBe(1);
    expect(new Set(column(venues, /address/)).size).toBe(2);
  });

  await test.step('3 brands under one umbrella brand', () => {
    const umbrellas = Object.keys(group).some((name) => /umbrella_brands?$/.test(name))
      ? rowsOf(group, 'umbrella_brand', 'umbrella_brands')
      : [];
    const brands = [...rowsOf(group, 'brand', 'brands'), ...umbrellas];
    expect(brands).toHaveLength(BRANDS_OF_VENUES + 1);
    const members = rowsOf(group, 'brand', 'brands');
    const parents = column(members, /(umbrella|parent).*_id$/).filter((parent) => parent !== null);
    expect(parents).toHaveLength(BRANDS_OF_VENUES);
    expect(new Set(parents).size).toBe(1);
    expect(brands.map((brand) => brand['id'])).toContain(parents[0]);
  });

  await test.step('1 legal entity, 3 warehouses, one per venue', () => {
    expect(rowsOf(group, 'legal_entity', 'legal_entities')).toHaveLength(1);
    const warehouses = rowsOf(group, 'warehouse', 'warehouses');
    expect(warehouses).toHaveLength(VENUES);
    expect(new Set(column(warehouses, VENUE_ID)).size).toBe(VENUES);
  });

  await test.step('every warehouse belongs to the legal entity, without a date', () => {
    const owners = column(rowsOf(group, 'warehouse', 'warehouses'), LEGAL_ENTITY_ID);
    const [legalEntity] = rowsOf(group, 'legal_entity', 'legal_entities');
    expect(new Set(owners)).toEqual(new Set([legalEntity?.['id']]));
  });

  await test.step('brands work in venues from a date', () => {
    const brandLinks = datedLinks(group, VENUE_ID, BRAND_ID);
    expect(new Set(column(brandLinks, VENUE_ID)).size).toBe(VENUES);
    expect(new Set(column(brandLinks, BRAND_ID)).size).toBe(BRANDS_OF_VENUES);
  });

  // Not needed any more: the second database must not depend on anything from the first one.
  first.destroy();
  const second = await launch({ environment });
  await second.waitUntilReady();
  expect(await createGroup(second)).toEqual(group);
});

test('a non-empty database is refused and not touched, and a warehouse cannot lose its owner', async ({ launch }) => {
  allowStarts(1);
  const system = await launch();
  await system.waitUntilReady();
  const group = await createGroup(system);
  const before = dumpDatabase(system.databaseContainer);

  const { exitCode, output } = await system.runCommand('group:create', 'M');

  expect(exitCode, output).not.toBe(0);
  expect(dumpDatabase(system.databaseContainer)).toBe(before);

  await test.step('the database itself keeps exactly one owner of every warehouse', () => {
    const container = system.databaseContainer;
    const warehouses = tableNamed(group, 'warehouse', 'warehouses');
    const legalEntities = tableNamed(group, 'legal_entity', 'legal_entities');
    expect(column(rowsOf(group, 'warehouse', 'warehouses'), LEGAL_ENTITY_ID)).toHaveLength(VENUES);
    const setOwner = (owner: string) => `update ${warehouses} set legal_entity_id = ${owner}`;

    expect(() => query(container, setOwner('null'))).toThrow(/not-null constraint/);
    expect(() => query(container, `delete from ${legalEntities}`)).toThrow(/foreign key constraint/);
    query(container, setOwner(`(select id from ${legalEntities})`));
    expect(dumpDatabase(container), 'the same owner again changes nothing').toBe(before);
  });
});

test('an unknown group is refused and nothing is written', async ({ launch }) => {
  allowStarts(1);
  const system = await launch();
  await system.waitUntilReady();
  const before = dumpDatabase(system.databaseContainer);

  const { exitCode, output } = await system.runCommand('group:create', 'NO-SUCH-GROUP');

  expect(exitCode, output).not.toBe(0);
  expect(output, 'the command itself exists').not.toContain('"group:create" not found');
  expect(dumpDatabase(system.databaseContainer)).toBe(before);
});
