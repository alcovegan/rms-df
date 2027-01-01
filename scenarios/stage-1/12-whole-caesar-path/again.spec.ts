import { query } from '../../support/database.js';
import { attachOutputOnFailure, expect, test } from '../../support/fixtures.js';
import { readerHeaders } from '../../support/sessions.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { CaesarPath, PHONE, startWithGroup } from './caesar-path.js';

/**
 * After the whole path everything calculated is thrown away and calculated anew. Nobody knows when the scenarios of another
 * file have ended, so the path is gone once more on a system of its own.
 */
test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.use(PHONE);

/** The clock of the server and its visits to the till go on, whatever is calculated. Everything else has to be the same. */
const GOES_ON = /"(now|lastSuccessAt|nextAttemptAt)":"[^"]*"/g;
/** Answers with figures that are calculated and not written down by anybody. */
const CALCULATED = [/^\/api\/morning$/, /^\/api\/shortages$/, /^\/api\/shifts\/[^/]+$/, /^\/api\/stock-counts\/[^/]+$/, /^\/api\/warehouses\/[^/]+\/stock$/, /^\/api\/venues\/.+\/days\/[^/]+$/, /^\/api\/venues\/.+\/sales\?/];

let started: StockSystem | undefined;
test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  started = await startWithGroup(checkout);
});
test.afterEach(async ({}, testInfo) => {
  if (started) await attachOutputOnFailure(testInfo, started.system);
});
test.afterAll(() => started?.system.destroy());

/** Status and text of every answer, by its address. */
async function answersOf({ system }: StockSystem, addresses: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const headers = await readerHeaders(`http://127.0.0.1:${system.ports.server}`);
  const answers = addresses.map(async (address) => {
    const response = await fetch(`http://127.0.0.1:${system.ports.server}${address}`, { headers });
    return [address, `${response.status} ${(await response.text()).replaceAll(GOES_ON, '"$1":"…"')}`] as const;
  });
  return new Map(await Promise.all(answers));
}

/** By the same sign as in ticket 08: what the server may delete can be calculated again, apart from the facts of the till. */
function calculatedTables({ container }: StockSystem): string {
  return query(
    container,
    `select string_agg(format('%I.%I', schemaname, tablename), ', ') from pg_tables
     where schemaname = 'rms' and has_table_privilege('rms_app', format('%I.%I', schemaname, tablename), 'DELETE')
       and tablename !~ 'sale_lines|receipt|moment'
       -- Who may sign in and is signed in cannot be calculated again.
       and tablename !~ '^(user|sign_in)_'`,
  );
}

test('after the whole path everything calculated is deleted, and `pnpm stock:recalculate` gives every page the same answers', async ({ page }) => {
  if (!started) throw new Error('The system of this file has not been started');
  const own = started;
  const path = await CaesarPath.begin(page, own, 'before the recalculation');
  await path.walk();
  await path.line.disconnect();
  const addresses = [...new Set(path.line.asked)].toSorted();
  const before = await answersOf(own, addresses);
  for (const [address, answer] of before) expect(answer, address).toMatch(/^200 /);

  await test.step('nothing calculated is left', async () => {
    const tables = calculatedTables(own);
    // The server notices within a second that costs are missing and would make them itself. The command comes as the owner.
    query(own.container, `revoke insert, update, delete on ${tables} from rms_app; truncate ${tables}`);
    const without = await answersOf(own, addresses);
    for (const kind of CALCULATED) {
      const lost = addresses.filter((address) => kind.test(address) && without.get(address) !== before.get(address));
      expect(lost, `${String(kind)} was read on the path and has lost its figures`).not.toEqual([]);
    }
  });

  await test.step('the same answers, letter by letter', async () => {
    const { exitCode, output } = await own.system.runCommand('stock:recalculate');
    expect(exitCode, output).toBe(0);
    const after = await answersOf(own, addresses);
    for (const [address, answer] of before) expect.soft(after.get(address), address).toBe(answer);
  });
});
