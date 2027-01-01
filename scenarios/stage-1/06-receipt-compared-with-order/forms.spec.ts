import { setTimeout as sleep } from 'node:timers/promises';

import type { Locator, Page } from '@playwright/test';

import { query } from '../../support/database.js';
import { named } from '../../support/kitchen-pages.js';
import { ORDER, PurchasePages, SUPPLIER, WITHOUT_ORDER } from '../../support/purchase-pages.js';
import { orderLine, orderOf, priceOf } from '../../support/purchases-api.js';
import { expect, type Purchases, test } from '../../support/purchases-system.js';
import { PageLine } from '../../support/page-line.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { ITEM, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** Everything that the earlier forms promise holds for an agreed price, an order and the receipt of an order too. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const SECOND_ANSWER_MS = 1_000;
const CLEAR = /очистить/i;
/** More than a page may wait for a silent server, see ticket 01. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;

/** One of the three forms, filled in for the goods and the supplier of one scenario. */
interface FormOfScenario {
  readonly pages: PurchasePages;
  readonly open: () => Promise<void>;
  readonly fill: () => Promise<void>;
  /** The number that is entered last. */
  readonly number: Locator;
  readonly entered: string;
  readonly choices: readonly RegExp[];
  /** How many times it has been recorded. */
  readonly recorded: () => Promise<number>;
  /** Somebody else takes the id for another content. */
  readonly takeId: (id: string) => Promise<unknown>;
}

const FORMS = {
  async price(purchases: Purchases, page: Page): Promise<FormOfScenario> {
    const pages = new PurchasePages(page, purchases.stock.system.webUrl);
    const [supplier, { meat }] = [purchases.supplier(), await purchases.goods()];
    return {
      pages,
      open: () => pages.openPurchases('purchases/price'),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.choose(SUPPLIER, supplier.name);
        await pages.choose(ITEM, meat.name);
        await pages.price().fill('350,5');
      },
      number: pages.price(),
      entered: '350,5',
      choices: [SUPPLIER, ITEM],
      recorded: async () => Number(query(purchases.stock.container, `select count(*) from rms.agreed_prices where supplier_id = '${supplier.id}'`)),
      takeId: async (id) => purchases.agree(purchases.supplier(), meat, '1', { id }),
    };
  },
  async order(purchases: Purchases, page: Page): Promise<FormOfScenario> {
    const { stock } = purchases;
    const pages = new PurchasePages(page, stock.system.webUrl);
    const [supplier, { meat }, warehouse] = [purchases.supplier(), await purchases.goods(), stock.newWarehouse()];
    const price = await purchases.agree(supplier, meat, '350');
    return {
      pages,
      open: () => pages.openPurchases('purchases/order'),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.choose(WAREHOUSE, warehouse.name);
        await pages.choose(SUPPLIER, supplier.name);
        await pages.fillOrderLine(meat, '9,5');
      },
      number: pages.quantity(),
      entered: '9,5',
      choices: [WAREHOUSE, SUPPLIER, ITEM],
      recorded: async () => (await purchases.api.orders()).filter((order) => order.warehouse.id === warehouse.id).length,
      takeId: async (id) => purchases.order(orderOf(supplier, stock.newWarehouse(), [orderLine('1', price)], { id })),
    };
  },
  async receipt(purchases: Purchases, page: Page): Promise<FormOfScenario> {
    const { stock } = purchases;
    const pages = new PurchasePages(page, stock.system.webUrl);
    const { meat } = await purchases.goods();
    const deal = await purchases.deal([[meat, '10', '350']]);
    return {
      pages,
      open: () => pages.open('stock/receipt'),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.choose(WAREHOUSE, deal.warehouse.name);
        await pages.choose(ORDER, deal.supplier.name);
        await pages.price().fill('360');
        await pages.quantity().fill('9,5');
      },
      number: pages.quantity(),
      entered: '9,5',
      choices: [WAREHOUSE, ORDER],
      recorded: async () => (await deal.shown()).receipts.length,
      takeId: async (id) => stock.record('goods_receipt', documentOf(stock.newWarehouse(), [documentLine(meat, '1', '1')], { id })),
    };
  },
} as const;

/** Everything that belongs to the document: nothing of it can be changed, or all of it can. */
async function expectEditable({ pages, number, choices }: FormOfScenario, isEditable: boolean): Promise<void> {
  await expect.poll(() => number.isEditable(), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  for (const name of choices) await expect.poll(() => pages.isChoiceOpen(name), `the choice ${String(name)}`).toBe(isEditable);
}

/** The page has got its answer: the form is gone, or it is a new one. */
async function expectSettled({ number }: FormOfScenario): Promise<void> {
  const isOpen = () => number.evaluateAll((fields) => fields.every((field) => !field.matches(':disabled, [readonly]')));
  await expect.poll(isOpen, 'the page has got its answer').toBe(true);
}

for (const [what, prepare] of Object.entries(FORMS)) {
  test.describe(`the form of a ${what}`, () => {
    for (const trouble of ['answer lost', 'server hangs', 'database down'] as const) {
      test(`${trouble}: it can be repeated but not changed, also after loading the page again, and counts once`, async ({ page, pageLine, purchases }) => {
        const form = await prepare(purchases, page);
        const { pages } = form;
        await form.open();
        await form.fill();
        await expectEditable(form, true);

        pageLine.breakFor('documents', trouble);
        await pages.mainButton.tap();
        await expectEditable(form, false);
        await expect(pages.mainButton).toBeEnabled({ timeout: SILENT_SERVER_TIMEOUT_MS });
        await pages.expectText(/повтор/i);
        await expect(pages.action(CLEAR), 'nobody knows yet whether it is recorded').toHaveCount(0);
        expect(await form.recorded()).toBe(trouble === 'answer lost' ? 1 : 0);
        pageLine.repair();
        await form.open();
        await expectEditable(form, false);
        await expect(form.number).toHaveValue(form.entered);
        await pages.mainButton.tap();

        await expect.poll(() => form.recorded()).toBe(1);
        await expect.poll(() => pageLine.sent.length).toBe(2);
        const [first, second] = pageLine.sent;
        expect(second, 'the same document').toEqual(first);
        await expect.poll(() => pages.text()).not.toMatch(/повторить отправку|неизвестно/i);
        await expectSettled(form);
        await form.open();
        await expect(form.number).toBeEditable();
      });
    }

    test('two quick taps record it once', async ({ page, pageLine, purchases }) => {
      const form = await prepare(purchases, page);
      await form.open();
      await form.fill();
      await form.pages.mainButton.scrollIntoViewIfNeeded();
      const box = await form.pages.mainButton.boundingBox();
      if (!box) throw new Error('The button is on the screen');
      const release = pageLine.hold();

      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      release();

      await expect.poll(() => form.recorded()).toBe(1);
      // Time for the answer to a second document, if the page has sent one.
      await sleep(SECOND_ANSWER_MS);
      await expect(form.pages.action(CLEAR), 'nobody is told about a refusal').toHaveCount(0);
      for (const sent of pageLine.sent) expect(sent, 'if there is a second one, it is the same').toEqual(pageLine.sent[0]);
    });

    test('a draft is still there after a look at another page and after loading the page again, until it is recorded', async ({ page, pageLine, purchases }) => {
      const form = await prepare(purchases, page);
      await form.open();
      await form.fill();
      const chosen = () => Promise.all(form.choices.map((name) => form.pages.chosen(name)));
      const before = await chosen();
      for (const leave of [() => form.pages.goTo('journal'), () => Promise.resolve()]) {
        await leave();
        await form.open();
        await expect(form.number).toHaveValue(form.entered);
        await expect.poll(chosen).toEqual(before);
      }

      await form.pages.mainButton.tap();
      await expect.poll(() => form.recorded()).toBe(1);
      expect(pageLine.sent).toHaveLength(1);
      await expectSettled(form);
      await form.open();
      await expect(form.number, 'what is recorded is not a draft any more').toHaveValue('');
      if (what === 'receipt') expect(await form.pages.chosenOrder()).toContain(WITHOUT_ORDER);
    });

    test('an id that is taken by another content: told in words, and the values can go under a new one', async ({ page, pageLine, purchases }) => {
      const form = await prepare(purchases, page);
      const { pages } = form;
      await form.open();
      await form.fill();
      pageLine.breakFor('documents', 'server silent');
      await pages.mainButton.tap();
      await expect.poll(() => pageLine.sent.length).toBe(1);
      await expectEditable(form, false);
      const id = String(pageLine.sent[0]?.body['id']);
      await form.takeId(id);
      pageLine.repair();

      await pages.mainButton.tap();
      await pages.expectText(/уже/i);
      await pages.expectNoText(/[a-z]+_[a-z]+/);
      await expect(form.number).toHaveValue(form.entered);
      await expect(pages.action(CLEAR).first(), 'after a refusal the form can be emptied').toBeVisible();
      await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (документ|заказ|цен|при[её]мк)/i).first().tap();
      if ((await form.recorded()) === 0 && (await pages.mainButton.isVisible())) await pages.mainButton.tap();

      await expect.poll(() => form.recorded()).toBe(1);
      expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
    });

    test('a mistake in the number is named next to its field, and the number alone is not sent either', async ({ page, pageLine, purchases }) => {
      const form = await prepare(purchases, page);
      const { pages, number } = form;
      await form.open();
      await form.fill();
      await expect(number).toHaveAttribute('inputmode', 'decimal');
      const calm = await pages.textsNear(number);
      const mistakes = what === 'price' ? ['', '0', '-1', '350,005', '10000000', 'abc'] : ['', '0', '-1', '9,5005', '1000000', '1e3', 'abc'];
      for (const mistake of mistakes) {
        await number.fill(mistake);
        await number.blur();
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
        const message = async () => (await pages.textsNear(number)).filter((text) => !calm.includes(text)).join(' ');
        await expect.poll(message, `a message next to the number "${mistake}"`).toMatch(/[а-яё]{3,}/i);
        expect(pageLine.sent, `nothing is sent with "${mistake}"`).toEqual([]);
      }
      await number.fill(form.entered);
      await pages.mainButton.tap();
      await expect.poll(() => form.recorded(), 'without mistakes').toBe(1);
      pageLine.sent.length = 0;

      // Another tab: what was chosen here stays chosen.
      const tab = await page.context().newPage();
      const line = new PageLine(tab);
      await line.connect();
      const other = await prepare(purchases, tab);
      await other.open();
      await other.number.fill(other.entered);
      const before = await other.pages.text();
      if (await other.pages.mainButton.isEnabled()) await other.pages.mainButton.tap();
      await expect.poll(() => other.pages.text(), 'the page tells what is missing').not.toBe(before);
      expect(line.sent).toEqual([]);
      expect(await other.recorded()).toBe(0);
      await line.disconnect();
    });
  });
}

test.describe('a receipt that was begun before there were orders', () => {
  /** As the page of ticket 05 keeps it in the tab. */
  const KEY = 'rms:draft:goods_receipt';
  const DRAFT_ID = '01990000-0000-4000-8000-0000000006a1';

  async function leaveDraft(page: Page, draft: object): Promise<void> {
    await page.addInitScript(
      ([key, value]) => {
        const mark = 'scenario:draft-is-left';
        if (sessionStorage.getItem(mark) !== null) return;
        sessionStorage.setItem(mark, 'yes');
        sessionStorage.setItem(key, value);
      },
      [KEY, JSON.stringify(draft)] as const,
    );
  }
  async function enteredBy(purchases: Purchases): Promise<{ item: Named; warehouse: Named; userId: string; entered: object }> {
    const [{ meat }, warehouse, { id: userId }] = [await purchases.goods(), purchases.stock.newWarehouse(), await purchases.stock.user(PETR)];
    const line = { key: 'line-1', stockItemId: meat.id, quantity: '9,5', price: '360' };
    return { item: meat, warehouse, userId, entered: { userId, warehouseId: warehouse.id, lines: [line] } };
  }

  test('the draft opens with everything that was typed, without an order, and can be recorded', async ({ page, pageLine, purchases, stock }) => {
    const { item, warehouse, entered } = await enteredBy(purchases);
    await leaveDraft(page, { id: DRAFT_ID.replace('6a1', '6a2'), entered });
    const pages = new PurchasePages(page, stock.system.webUrl);
    // A draft of the version before goes to the person whom it names.
    await pages.signIn(PETR);
    await pages.open('stock/receipt');

    await expect(pages.quantity()).toHaveValue('9,5');
    await expect(pages.price()).toHaveValue('360');
    expect(await pages.chosen(WAREHOUSE)).toContain(warehouse.name);
    expect(await pages.chosen(ITEM)).toMatch(named(item));
    expect(await pages.chosenOrder()).toContain(WITHOUT_ORDER);
    await pages.mainButton.tap();
    await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
    expect(pageLine.sent).toHaveLength(1);
  });

  test('sent then and without an answer: it is repeated exactly as it was, and counts once', async ({ page, pageLine, purchases, stock }) => {
    const { item, warehouse, userId, entered } = await enteredBy(purchases);
    const body = { id: DRAFT_ID.replace('6a1', '6a3'), warehouseId: warehouse.id, happenedAt: minutesAgo(5), lines: [documentLine(item, '9.5', '360')] };
    await stock.record('goods_receipt', body, await stock.user(PETR));
    await leaveDraft(page, { id: body.id, entered, sent: { userId, body } });
    const pages = new PurchasePages(page, stock.system.webUrl);
    await pages.signIn(PETR);
    await pages.open('stock/receipt');
    await expect.poll(() => pages.quantity().isEditable()).toBe(false);
    await pages.expectText(/повтор/i);

    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    expect(pageLine.sent[0]).toEqual({ path: '/api/goods-receipts', userId, body });
    await pages.expectNoText(/уже записано|другое/i);
    expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420' });
  });
});

test('the drafts of a price, an order and a receipt do not mix', async ({ page, purchases }) => {
  const [price, order, receipt] = [await FORMS.price(purchases, page), await FORMS.order(purchases, page), await FORMS.receipt(purchases, page)];
  for (const form of [price, order, receipt]) {
    await form.open();
    await expect(form.number).toHaveValue('');
    await form.fill();
  }
  for (const form of [price, order, receipt]) {
    await form.open();
    await expect(form.number).toHaveValue(form.entered);
    expect(await form.recorded()).toBe(0);
  }
});

test('one item twice in an order is a mistake that the page names', async ({ page, pageLine, purchases, stock }) => {
  const [supplier, { meat }, warehouse] = [purchases.supplier(), await purchases.goods(), stock.newWarehouse()];
  await purchases.api.sendPrice(priceOf(supplier, meat, '350'), await stock.user());
  const pages = new PurchasePages(page, stock.system.webUrl);
  await pages.openPurchases('purchases/order');
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.choose(SUPPLIER, supplier.name);
  await pages.fillOrderLine(meat, '1');
  await pages.addLine();
  // A page may also not offer it a second time.
  if (named(meat).test(await pages.offered(ITEM, 1))) await pages.fillOrderLine(meat, '2', 1);
  else await pages.quantity(1).fill('2');
  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();

  await pages.expectText(/уже|дважды|два раза|повтор|выберите/i);
  expect(pageLine.sent).toEqual([]);
});
