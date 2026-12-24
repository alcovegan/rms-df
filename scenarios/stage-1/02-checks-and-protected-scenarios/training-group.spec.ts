import { type Row, dumpDatabase, readTables, type Tables } from '../../support/database.js';
import { allowStarts, expect, test } from '../../support/fixtures.js';
import type { DevSystem } from '../../support/system.js';

const VENUES = 3;
const BRANDS_OF_VENUES = 3;

test.describe.configure({ mode: 'default' });

async function createGroup(system: DevSystem): Promise<Tables> {
  const before = readTables(system.databaseContainer);
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
  const after = readTables(system.databaseContainer);
  // Only what the command has written: the journal of migrations may keep the time of the migration.
  return Object.fromEntries(
    Object.entries(after).filter(([name, rows]) => JSON.stringify(rows) !== JSON.stringify(before[name])),
  );
}

/** Rows of the table named after a term of the glossary, in singular or plural. */
function rowsOf(tables: Tables, ...names: string[]): readonly Row[] {
  const found = Object.entries(tables).filter(([name]) => names.includes(name.split('.').at(-1) ?? ''));
  if (found.length !== 1) throw new Error(`Expected a table ${names.join(' or ')} among ${Object.keys(tables).join(', ')}`);
  return found.flatMap(([, rows]) => rows);
}

function column(rows: readonly Row[], pattern: RegExp): unknown[] {
  const name = Object.keys(rows[0] ?? {}).find((candidate) => pattern.test(candidate));
  if (!name) throw new Error(`Expected a column ${pattern.source} among ${Object.keys(rows[0] ?? {}).join(', ')}`);
  return rows.map((row) => row[name]);
}

const VENUE_ID = /^venue_id$/;
const BRAND_ID = /^brand_id$/;
const WAREHOUSE_ID = /^warehouse_id$/;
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
  const first = await launch();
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

  await test.step('links to brands and legal entities act from a date', () => {
    const brandLinks = datedLinks(group, VENUE_ID, BRAND_ID);
    expect(new Set(column(brandLinks, VENUE_ID)).size).toBe(VENUES);
    expect(new Set(column(brandLinks, BRAND_ID)).size).toBe(BRANDS_OF_VENUES);

    const warehouses = rowsOf(group, 'warehouse', 'warehouses');
    const isColumn = hasColumns(warehouses, LEGAL_ENTITY_ID);
    const owners = isColumn ? warehouses : datedLinks(group, WAREHOUSE_ID, LEGAL_ENTITY_ID);
    expect(owners).toHaveLength(VENUES);
    expect(new Set(column(owners, LEGAL_ENTITY_ID)).size).toBe(1);
  });

  // Not needed any more: the second database must not depend on anything from the first one.
  first.destroy();
  const second = await launch();
  await second.waitUntilReady();
  expect(await createGroup(second)).toEqual(group);
});

test('a non-empty database is refused and not touched', async ({ launch }) => {
  allowStarts(1);
  const system = await launch();
  await system.waitUntilReady();
  await createGroup(system);
  const before = dumpDatabase(system.databaseContainer);

  const { exitCode, output } = await system.runCommand('group:create', 'M');

  expect(exitCode, output).not.toBe(0);
  expect(dumpDatabase(system.databaseContainer)).toBe(before);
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
