import { randomUUID } from 'node:crypto';

import { query, queryAs, readRows } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { bodyOf, targetOf } from '../../support/morning-api.js';
import { expect, minutesTo, simpleShop, test, Venue } from '../../support/morning-system.js';
import { parseUtcTime } from '../../support/status-api.js';
import { NOT_FOUND, RECORDED_DIFFERENTLY, said, USER_UNKNOWN, WRONG } from '../../support/stock-counts-system.js';
import { TARGET_RECORDED } from '../../support/stock-api.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/** The target of a venue: since when it holds, that it is recorded once, and what is written down about it. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const TABLE = 'rms.food_cost_targets';
const INSUFFICIENT_PRIVILEGE = /ERROR:\s+42501:/;
const AT_ONCE = 6;

function recorded({ trade, id }: Venue): number {
  return readRows(trade.container, TABLE).filter((row) => row['venue_id'] === id).length;
}

/** Sold on the day before yesterday, yesterday and today: 100 of 450 each time, 22.2 %. */
async function threeDays(venue: Venue, day: string): Promise<void> {
  const { shop, dish } = await simpleShop(venue, day);
  await venue.sell(shop, ...[-9, -1, 0].map((back) => venue.dayShift(shop, dayAfter(day, back), [shop.receipt(minutesTo(shop, `${dayAfter(day, back)}T12:00:00`), shop.line(dish, '1'))])));
}

test('without a target nothing is compared. The first one holds for yesterday and for all days before', async ({ venue, day, stock }) => {
  await threeDays(venue, day);
  expect(await venue.shown()).toMatchObject({ target: null, foodCost: '22.2', overspend: null, deviation: null, causes: [] });
  await venue.check('without a target');

  const body = targetOf(venue, '13');
  const answer = await venue.api.sendTarget(body, await stock.user(OLGA));
  expect(said(answer)).toEqual({ status: 201, body: { ...body, validFrom: day } });
  venue.remembersPlan('13', day);

  const shown = await venue.shown();
  expect(shown).toMatchObject({ target: '13', overspend: '41.5', deviation: '9.2' });
  expect(shown.days.map(({ target }) => target), 'also the days before it').toEqual(Array(28).fill('13'));
  expect(shown.days.filter(({ overspend }) => overspend !== null).map((one) => [one.day, one.overspend])).toEqual([-9, -1, 0].map((back) => [dayAfter(day, back), '41.5']));
  await venue.check('the first target');
});

test('a changed target holds from yesterday on, the days before keep the one that they had', async ({ venue, day }) => {
  await threeDays(venue, day);
  venue.planSince('30', dayAfter(day, -20));
  venue.planSince('25', dayAfter(day, -5));
  await venue.check('two targets of earlier days');
  await venue.plan('20');

  const { target, overspend, days } = await venue.shown();
  expect([target, overspend]).toEqual(['20', '10']);
  const targets = days.map((one) => one.target);
  // The first target counts for the days before it too.
  expect(targets).toEqual(Array.from({ length: 28 }, (_day, index) => (index < 22 ? '30' : index < 27 ? '25' : '20')));
  expect(days.filter((one) => one.overspend !== null).map((one) => one.overspend)).toEqual(['-35', '-12.5', '10']);
  await venue.check('three targets');
  expect(await venue.checkDay('the day before by itself', dayAfter(day, -1))).toMatchObject({ target: '25', overspend: '-12.5' });
  expect(await venue.checkDay('today', dayAfter(day, 1))).toMatchObject({ target: '20' });
});

test('of two targets with one first day the later one counts, also if it is the one from before', async ({ venue, day }) => {
  await threeDays(venue, day);
  await venue.plan('13');
  await venue.plan('31.5');
  expect(await venue.shown()).toMatchObject({ target: '31.5', deviation: '-9.3' });
  await venue.check('the second one');
  await venue.plan('13');
  expect(await venue.shown()).toMatchObject({ target: '13', deviation: '9.2' });
  await venue.check('the first one again');
  expect(recorded(venue), 'nothing is overwritten').toBe(3);
});

test('it is told whether a target begins before yesterday: then the days before keep it', async ({ venue, day }) => {
  const isTold = async () => (await venue.shown()).hasEarlierTarget;
  expect(await isTold(), 'there is none').toBe(false);
  await venue.plan('31');
  expect(await isTold(), 'the first one, set today').toBe(false);
  await venue.plan('13');
  expect(await isTold(), 'a mistake that was corrected at once').toBe(false);
  expect((await venue.shown()).days.map(({ target }) => target), 'and all days are measured by the right one').toEqual(Array.from({ length: 28 }, () => '13'));
  await venue.check('corrected at once');

  venue.planSince('20', dayAfter(day, -1));
  expect(await isTold(), 'one of the day before').toBe(true);
  await venue.check('one of the day before');
});

test('a target belongs to one venue', async ({ venue, day, trade }) => {
  const other = new Venue(trade);
  await venue.plan('13');
  expect((await other.shown()).target).toBeNull();
  await other.plan('27.5');
  expect([(await venue.shown()).target, (await other.shown()).target]).toEqual(['13', '27.5']);
  expect((await venue.api.venueDay(venue.id, day)).target).toBe('13');
});

test('the same target sent again gets the very first answer, whatever has happened since', async ({ venue, day, stock, trade }) => {
  const olga = await stock.user(OLGA);
  const body = targetOf(venue, '13.5');
  const first = await venue.api.sendTarget(body, olga);
  expect(first.status).toBe(201);
  expect(said(await venue.api.sendTarget({ ...body, percent: '13.5' }, olga))).toEqual({ status: 200, body: first.body });
  await venue.api.sendTarget(targetOf(venue, '20'), olga);
  // As if the first one had been sent some days ago.
  query(trade.container, `update ${TABLE} set valid_from = '${dayAfter(day, -3)}' where id = '${body.id}'`);

  const again = await venue.api.sendTarget(body, olga);

  expect(said(again)).toEqual({ status: 200, body: { ...body, validFrom: dayAfter(day, -3) } });
  expect((await venue.shown()).target, 'and changes nothing').toBe('20');
  expect(recorded(venue)).toBe(2);
  expect(await venue.api.targetEntries(venue)).toHaveLength(2);
});

test('9 and 9.0 are the same target', async ({ venue, stock }) => {
  const olga = await stock.user(OLGA);
  const body = targetOf(venue, '9.0');
  expect(bodyOf(await venue.api.sendTarget(body, olga), 201)).toMatchObject({ percent: '9' });
  expect((await venue.api.sendTarget({ ...body, percent: '9' }, olga)).status).toBe(200);
  expect(recorded(venue)).toBe(1);
});

test('sent six times at once, a target is recorded once', async ({ venue, stock }) => {
  const olga = await stock.user(OLGA);
  const body = targetOf(venue, '13');
  const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => venue.api.sendTarget(body, olga)));
  expect(answers.map(({ status }) => status).toSorted((one, other) => one - other)).toEqual(Array.from({ length: AT_ONCE }, (_answer, index) => (index < AT_ONCE - 1 ? 200 : 201)));
  for (const answer of answers) expect(answer.body).toEqual(answers[0]?.body);
  expect(recorded(venue)).toBe(1);
  expect(await venue.api.targetEntries(venue)).toHaveLength(1);
});

test('several people set a target at once: all are recorded, one counts, and the journal knows what was before each', async ({ venue, stock }) => {
  const olga = await stock.user(OLGA);
  const percents = ['11', '12', '13', '14', '15', '16'];
  const answers = await Promise.all(percents.map((percent) => venue.api.sendTarget(targetOf(venue, percent), olga)));
  expect(answers.map(({ status }) => status)).toEqual(percents.map(() => 201));

  const entries = (await venue.api.targetEntries(venue)).toReversed();
  expect(entries.map(({ percent }) => String(percent)).toSorted()).toEqual(percents);
  expect(entries.map(({ previousPercent }) => previousPercent), 'a chain without a gap').toEqual([null, ...entries.slice(0, -1).map(({ percent }) => percent)]);
  expect((await venue.shown()).target).toBe(entries.at(-1)?.['percent']);
});

test('refusals: nothing is recorded, and the number stays free', async ({ venue, stock, trade }) => {
  const [olga, anna] = [await stock.user(OLGA), await stock.user(ANNA)];
  const body = targetOf(venue, '13');
  await trade.kitchen.expectNoTrace(async () => {
    for (const percent of ['0', '0.0', '-1', '100.1', '101', '13.55', '13,5', '', ' ', '1e1', 'много', 13, null]) {
      expect.soft(said(await venue.api.sendTarget({ ...body, percent }, olga)), JSON.stringify(percent)).toEqual(WRONG);
    }
    const { percent: _percent, ...withoutPercent } = body;
    expect(said(await venue.api.sendTarget(withoutPercent, olga))).toEqual(WRONG);
    expect(said(await venue.api.sendTarget({ ...body, id: '7' }, olga))).toEqual(WRONG);
    expect(said(await venue.api.sendTarget({ ...body, venueId: 'здесь' }, olga))).toEqual(WRONG);
    expect(said(await venue.api.sendTarget({ ...body, venueId: randomUUID() }, olga))).toEqual(NOT_FOUND);
    expect(said(await venue.api.sendTarget(body, undefined))).toEqual(USER_UNKNOWN);
    expect(said(await venue.api.sendTarget(body, { id: randomUUID() }))).toEqual(USER_UNKNOWN);
  });

  expect((await venue.api.sendTarget(body, olga)).status, 'the corrected one goes under the same number').toBe(201);
  await trade.kitchen.expectNoTrace(async () => {
    expect(said(await venue.api.sendTarget({ ...body, percent: '14' }, olga))).toEqual(RECORDED_DIFFERENTLY);
    expect(said(await venue.api.sendTarget({ ...body, venueId: '019b7000-0000-7000-8000-000000000301' }, olga))).toEqual(RECORDED_DIFFERENTLY);
    expect(said(await venue.api.sendTarget(body, anna))).toEqual(RECORDED_DIFFERENTLY);
  });
  for (const percent of ['0.1', '100', '99.9']) {
    expect((await venue.api.sendTarget(targetOf(venue, percent), olga)).status, percent).toBe(201);
    expect((await venue.shown()).target).toBe(percent);
  }
});

test('the journal tells who has set it, when, for which venue, and what it was before', async ({ venue, day, stock }) => {
  const olga = await stock.user(OLGA);
  await venue.plan('12');
  const before = Date.now();
  await venue.plan('13');
  const [entry, earlier, ...others] = await venue.api.targetEntries(venue);
  expect(others).toEqual([]);
  expect(entry).toMatchObject({ action: TARGET_RECORDED, userName: olga.name, venue: { id: venue.id, name: venue.name }, percent: '13', previousPercent: '12', validFrom: day, lines: [] });
  expect(earlier).toMatchObject({ percent: '12', previousPercent: null });
  for (const field of ['documentId', 'warehouseName', 'happenedAt']) expect(entry).not.toHaveProperty(field);
  expect(Math.abs(parseUtcTime(entry?.['at']) - before), 'by the clock of the database').toBeLessThan(60_000);
  const [newest] = await stock.api.wholeAuditLog();
  expect(mappingOf(newest)['id']).toBe(entry?.['id']);
});

test('a target and its entry of the journal are recorded together or not at all', async ({ venue, stock, trade }) => {
  const olga = await stock.user(OLGA);
  const body = targetOf(venue, '13');
  const { container } = trade;
  try {
    query(
      container,
      `create schema scenario_target; create function scenario_target.refuse() returns trigger language plpgsql as
       $$ begin if new.action = '${TARGET_RECORDED}' then raise exception 'the journal of the scenario is closed'; end if; return new; end $$;
       create trigger scenario_target before insert on rms.audit_log for each row execute function scenario_target.refuse()`,
    );
    expect((await venue.api.sendTarget(body, olga)).status).toBeGreaterThanOrEqual(500);
    expect(recorded(venue)).toBe(0);
    expect((await venue.shown()).target).toBeNull();
  } finally {
    query(container, 'drop schema if exists scenario_target cascade');
  }
  expect((await venue.api.sendTarget(body, olga)).status).toBe(201);
  expect(await venue.api.targetEntries(venue)).toHaveLength(1);
});

test('PostgreSQL lets the server only read and add targets, and keeps impossible ones out', async ({ venue, day, trade }) => {
  // An entry about a document is needed below, also if this scenario is the first one of its system.
  await simpleShop(venue, day);
  await venue.plan('13');
  const { container } = trade;
  const granted = query(
    container,
    `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES']) as name where has_table_privilege('rms_app', '${TABLE}', name)
     union all select 'UPDATE' where has_any_column_privilege('rms_app', '${TABLE}', 'UPDATE')`,
  );
  expect(granted).toBe('INSERT SELECT');
  const refusalOf = (ask: (container: string, sql: string) => string, sql: string): string => {
    try {
      ask(container, `begin; ${sql}; rollback`);
      return 'PostgreSQL has allowed it';
    } catch (error) {
      return String(error);
    }
  };
  const asServer = (_container: string, sql: string) => queryAs('rms_app', container, sql);
  expect(refusalOf(asServer, `update ${TABLE} set percent = 50 where venue_id = '${venue.id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
  expect(refusalOf(asServer, `delete from ${TABLE} where venue_id = '${venue.id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
  for (const percent of ['0', '-1', '100.1', '13.55']) {
    const insert = `insert into ${TABLE} (id, venue_id, percent, valid_from, author_id) select gen_random_uuid(), venue_id, ${percent}, valid_from, author_id from ${TABLE} where venue_id = '${venue.id}' limit 1`;
    expect.soft(refusalOf(query, insert), percent).toMatch(/violates check constraint/);
  }
  const withDocument = `insert into rms.audit_log (user_id, action, document_id, content) select user_id, '${TARGET_RECORDED}', document_id, content from rms.audit_log where document_id is not null limit 1`;
  expect(refusalOf(query, withDocument), 'a target is no document of the stock').toMatch(/violates check constraint/);
});

test('group M has no target: setting it is a step of the owner', async ({ trade }) => {
  expect(readRows(trade.container, TABLE).filter((row) => String(row['venue_id']).startsWith('019b7000-'))).toEqual([]);
});
