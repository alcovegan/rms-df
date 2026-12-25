import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { query } from '../../support/database.js';
import { mappingOf, parseObjects, type Mapping } from '../../support/json.js';
import { KitchenPages } from '../../support/kitchen-pages.js';
import { answerText, expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { documentLine, documentOf, type Named } from '../../support/stock-api.js';
import type { StockSystem } from '../../support/stock-system.js';

/** A price is corrected from the journal, so an entry must not become unreachable because others have come after it. */
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const LOG = '/api/audit-log';
const ENTRIES_AT_ONCE = 100;
const OLDER = /показать (более )?(ранн|стар)|ещё записи|ранее/i;
/** The journal asks every half a minute. */
const NEXT_QUESTION_TIMEOUT_MS = 45_000;
const REACTION_MS = 500;

interface Entries {
  readonly entries: Mapping[];
  readonly hasOlder: unknown;
}

async function readEntries(stock: StockSystem, before?: string): Promise<Entries> {
  const answer = await stock.api.ask(before === undefined ? LOG : `${LOG}?before=${before}`);
  expect(answer.status, answerText(answer)).toBe(200);
  const { entries, hasOlder } = mappingOf(answer.body);
  return { entries: parseObjects(JSON.stringify(entries ?? null)), hasOlder };
}

/** Records receipts one after the other and returns their ids, the newest first. */
async function receive(stock: StockSystem, item: Named, warehouse: Named, count: number): Promise<string[]> {
  const user = await stock.user();
  const receipts = Array.from({ length: count }, () => documentOf(warehouse, [documentLine(item, '1', '100')]));
  for (const body of receipts) await stock.record('goods_receipt', body, user);
  return receipts.map(({ id }) => id).toReversed();
}

async function openJournal(kitchen: Kitchen, page: Page): Promise<KitchenPages> {
  const pages = new KitchenPages(page, kitchen.stock.system.webUrl);
  await pages.open('journal');
  return pages;
}

/** Those of the documents that the journal shows with a link to their correction, from the top to the bottom. */
async function shownOf(pages: KitchenPages, documentIds: readonly string[]): Promise<string[]> {
  const links = pages.main.locator('a[href*="/stock/correction/"]');
  const ids = await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')?.split('/').at(-1) ?? ''));
  return ids.filter((id) => documentIds.includes(id));
}

/** Nothing twice, nothing left out, and in the order of recording: the shown ones are the newest ones. */
async function expectUnbroken(pages: KitchenPages, documentIds: readonly string[]): Promise<number> {
  const shown = await shownOf(pages, documentIds);
  expect(shown).toEqual(documentIds.slice(0, shown.length));
  return shown.length;
}

test('the server gives the whole log in parts of a hundred, whatever is recorded between two questions', async ({ kitchen, stock }) => {
  const [item, warehouse] = [await kitchen.goods(), stock.newWarehouse()];
  await receive(stock, item, warehouse, 2 * ENTRIES_AT_ONCE + 5);
  const count = () => Number(query(stock.container, 'select count(*) from rms.audit_log'));
  const total = count();

  const found: Mapping[] = [];
  let part = await readEntries(stock);
  found.push(...part.entries);
  while (part.hasOlder === true && found.length <= total) {
    expect(part.entries).toHaveLength(ENTRIES_AT_ONCE);
    await receive(stock, item, warehouse, 1);
    part = await readEntries(stock, String(found.at(-1)?.['id']));
    found.push(...part.entries);
  }

  expect(part.hasOlder).toBe(false);
  expect(found).toHaveLength(total);
  expect(new Set(found.map(({ id }) => id)).size, 'no entry twice').toBe(total);
  const moments = found.map(({ at }) => Date.parse(String(at)));
  expect(moments, 'the newest first').toEqual(moments.toSorted((one, other) => other - one));

  await test.step('exactly a hundred are left, and none', async () => {
    const hundred = await readEntries(stock, String(found.at(-ENTRIES_AT_ONCE - 1)?.['id']));
    expect(hundred.entries.map(({ id }) => id)).toEqual(found.slice(-ENTRIES_AT_ONCE).map(({ id }) => id));
    expect(hundred.hasOlder).toBe(false);
    expect((await readEntries(stock, String(found.at(-ENTRIES_AT_ONCE - 2)?.['id']))).hasOlder).toBe(true);
    expect(await readEntries(stock, String(found.at(-1)?.['id']))).toEqual({ entries: [], hasOlder: false });
  });
  await test.step('an entry that nobody knows', async () => {
    expect((await stock.api.ask(`${LOG}?before=${randomUUID()}`)).status).toBe(404);
    for (const wrong of ['', 'x', '1']) expect((await stock.api.ask(`${LOG}?before=${wrong}`)).status, `before=${wrong}`).toBe(400);
  });
});

test('the price of a receipt from long ago is corrected from the journal', async ({ kitchen, page, pageLine, stock }) => {
  const [item, warehouse] = [await kitchen.goods(), stock.newWarehouse()];
  const documents = await receive(stock, item, warehouse, ENTRIES_AT_ONCE + 20);
  const first = documents.at(-1) ?? '';
  const pages = await openJournal(kitchen, page);
  const button = pages.main.getByRole('button', { name: OLDER });
  await expect(button).toBeVisible();
  expect(await shownOf(pages, documents)).toEqual(documents.slice(0, ENTRIES_AT_ONCE));

  await test.step('two quick taps ask once, and what a person is looking at stays in its place', async () => {
    await button.scrollIntoViewIfNeeded();
    const lastShown = pages.correctionLink(documents[ENTRIES_AT_ONCE - 1] ?? '');
    const place = (await lastShown.boundingBox())?.y ?? Number.NaN;
    const olderQuestions = () => pageLine.asked.filter((address) => address.includes('before=')).length;
    const asked = olderQuestions();
    const release = pageLine.holdQuestions(LOG);
    const box = await button.boundingBox();
    if (!box) throw new Error('The button is on the screen');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(REACTION_MS);
    release();
    await expect(pages.correctionLink(first)).toBeVisible();
    expect(olderQuestions() - asked).toBe(1);
    expect(Math.abs(((await lastShown.boundingBox())?.y ?? Number.NaN) - place)).toBeLessThanOrEqual(1);
  });

  expect(await expectUnbroken(pages, documents)).toBe(documents.length);
  await pages.correctionLink(first).tap();
  await expect(pages.correctionHeading).toBeVisible();
  await expect(pages.price()).toHaveValue(/^100$/);
});

test('a server that is away while older entries are asked for: said in words, and nothing gets lost', async ({ kitchen, page, pageLine, stock }) => {
  const documents = await receive(stock, await kitchen.goods(), stock.newWarehouse(), ENTRIES_AT_ONCE + 5);
  const pages = await openJournal(kitchen, page);
  const button = pages.main.getByRole('button', { name: OLDER });
  await expect(button).toBeVisible();

  pageLine.breakFor('questions', 'server silent');
  await button.tap();
  await pages.expectText(/не отвечает|не удалось|не загруз/i);
  await expect(button).toBeVisible();
  expect(await expectUnbroken(pages, documents)).toBe(ENTRIES_AT_ONCE);

  pageLine.repair();
  await expect(button).toBeEnabled();
  await button.tap();
  await expect.poll(() => expectUnbroken(pages, documents)).toBe(documents.length);
});

test('older entries stay while new ones come, also after a phone has slept for a long time', async ({ kitchen, page, pageLine, stock }) => {
  test.setTimeout(240_000);
  const [item, warehouse] = [await kitchen.goods(), stock.newWarehouse()];
  let documents = await receive(stock, item, warehouse, ENTRIES_AT_ONCE + 20);
  const pages = await openJournal(kitchen, page);
  const button = pages.main.getByRole('button', { name: OLDER });
  await button.tap();
  await expect.poll(() => expectUnbroken(pages, documents)).toBe(documents.length);

  documents = [...(await receive(stock, item, warehouse, 3)), ...documents];
  await expect(pages.correctionLink(documents[0] ?? '')).toBeVisible({ timeout: NEXT_QUESTION_TIMEOUT_MS });
  expect(await expectUnbroken(pages, documents)).toBe(documents.length);

  await test.step('more new entries than the server gives at once', async () => {
    pageLine.breakFor('questions', 'server silent');
    documents = [...(await receive(stock, item, warehouse, ENTRIES_AT_ONCE + 10)), ...documents];
    pageLine.repair();
    await expect(pages.correctionLink(documents[0] ?? '')).toBeVisible({ timeout: NEXT_QUESTION_TIMEOUT_MS });
    let shown = await expectUnbroken(pages, documents);
    expect(shown).toBeGreaterThanOrEqual(ENTRIES_AT_ONCE);
    while (shown < documents.length) {
      const before = shown;
      await button.tap();
      await expect.poll(async () => (await shownOf(pages, documents)).length).toBeGreaterThan(before);
      shown = await expectUnbroken(pages, documents);
    }
  });
});

test('without older entries there is no button, also if the server does not say anything about them', async ({ kitchen, page, pageLine, stock }) => {
  const documents = await receive(stock, await kitchen.goods(), stock.newWarehouse(), 2);
  const entries = (await stock.api.wholeAuditLog()).slice(0, 2);
  for (const answer of [{ entries }, { entries, hasOlder: false }]) {
    pageLine.answerWith({ [LOG]: answer });
    const pages = await openJournal(kitchen, page);
    await expect(pages.correctionLink(documents[1] ?? '')).toBeVisible();
    await expect(pages.main.getByRole('button', { name: OLDER })).toHaveCount(0);
  }
});
