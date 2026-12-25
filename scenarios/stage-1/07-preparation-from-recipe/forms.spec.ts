import { setTimeout as sleep } from 'node:timers/promises';

import type { Locator, Page } from '@playwright/test';

import { databaseClock } from '../../support/database.js';
import { cookingOf, correctionOf, recipeOf, take } from '../../support/kitchen-api.js';
import { INGREDIENT, KitchenPages, named, PREPARATION } from '../../support/kitchen-pages.js';
import { answerText, expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { giveOwnClock } from '../../support/phone-clock.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { CHICKEN, ANNA, PETR } from '../../support/stock-system.js';
import { ITEM, WAREHOUSE, WHO } from '../../support/stock-pages.js';

/** Everything that the forms of ticket 05 promise holds for a cooking, a recipe and a correction too. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const SECOND_ANSWER_MS = 1_000;
const CLEAR = /очистить/i;
/** More than a page may wait for a silent server, see ticket 01. */
const SILENT_SERVER_TIMEOUT_MS = 20_000;

/** One of the three forms, filled in for the goods and the warehouse of one scenario. */
interface FormOfScenario {
  readonly pages: KitchenPages;
  /** What is taken or what has been bought. */
  readonly oil: Named;
  readonly open: () => Promise<void>;
  readonly fill: () => Promise<void>;
  /** The number that is entered last and the button that adds a line, if there is one. */
  readonly number: Locator;
  readonly entered: string;
  readonly choices: readonly RegExp[];
  /** How many times it has been recorded. */
  readonly recorded: () => Promise<number>;
  /** Opens the form once more: it is about today and not about what has been recorded. */
  readonly expectNoDraft: () => Promise<void>;
  /** Somebody else takes the id for another content. */
  readonly takeId: (id: string) => Promise<void>;
}

async function openAll(kitchen: Kitchen, page: Page) {
  const { stock } = kitchen;
  const [oil, sauce, user] = await Promise.all([kitchen.goods('l'), kitchen.preparation(), stock.user(PETR)]);
  const warehouse = stock.newWarehouse();
  const receipt = documentOf(warehouse, [documentLine(oil, '9', '250')], { happenedAt: minutesAgo(5) });
  await stock.record('goods_receipt', receipt);
  return { oil, sauce, user, warehouse, receipt, pages: new KitchenPages(page, stock.system.webUrl) };
}

const FORMS = {
  async cooking(kitchen: Kitchen, page: Page): Promise<FormOfScenario> {
    const { pages, oil, sauce, warehouse } = await openAll(kitchen, page);
    await kitchen.recipe(sauce, '1', [take(oil, '1')]);
    return {
      pages,
      oil,
      open: () => pages.open('stock/cooking'),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.choose(WAREHOUSE, warehouse.name);
        await pages.choose(PREPARATION, sauce.name);
        await pages.made.fill('1,5');
      },
      number: pages.made,
      entered: '1,5',
      choices: [WHO, WAREHOUSE, PREPARATION],
      expectNoDraft: async () => {
        await pages.open('stock/cooking');
        await expect(pages.made).toHaveValue('');
      },
      recorded: async () => Number((await kitchen.rows(warehouse)).get(sauce.id)?.quantity ?? '0') / 1.5,
      takeId: async (id) => {
        await kitchen.stock.record('goods_receipt', documentOf(kitchen.stock.newWarehouse(), [documentLine(oil, '1', '1')], { id }));
      },
    };
  },
  async recipe(kitchen: Kitchen, page: Page): Promise<FormOfScenario> {
    const { pages, oil, sauce, user } = await openAll(kitchen, page);
    return {
      pages,
      oil,
      open: () => pages.open('recipes/new'),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.choose(PREPARATION, sauce.name);
        await pages.output.fill('2');
        await pages.fillIngredient(oil, '1,5');
      },
      number: pages.taken(),
      entered: '1,5',
      choices: [WHO, PREPARATION, INGREDIENT],
      expectNoDraft: async () => {
        await pages.open('recipes/new');
        // Neither the preparation nor its ingredients are chosen any more.
        await expect(pages.output).toHaveValue('');
      },
      recorded: async () => (await kitchen.preparationNamed(sauce.name)).recipes.length,
      takeId: async (id) => {
        const other = await kitchen.preparation();
        expect((await kitchen.api.sendRecipe(recipeOf(other, '1', [take(oil, '1')], { id }), user)).status).toBe(201);
      },
    };
  },
  async correction(kitchen: Kitchen, page: Page): Promise<FormOfScenario> {
    const { pages, oil, user, receipt } = await openAll(kitchen, page);
    return {
      pages,
      oil,
      open: () => pages.openCorrection(receipt.id),
      fill: async () => {
        await pages.choose(WHO, ANNA);
        await pages.price().fill('260,5');
      },
      number: pages.price(),
      entered: '260,5',
      choices: [WHO],
      expectNoDraft: async () => {
        await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(2, { 1: '270' }), user);
        await pages.openCorrection(receipt.id);
        await expect(pages.price()).toHaveValue('270');
      },
      recorded: async () => (await kitchen.api.document(receipt.id)).version - 1,
      takeId: async (id) => {
        const other = documentOf(kitchen.stock.newWarehouse(), [documentLine(oil, '1', '1')]);
        await kitchen.stock.record('goods_receipt', other);
        const answer = await kitchen.api.sendCorrection('goods_receipt', other.id, correctionOf(1, { 1: '2' }, id), user);
        expect(answer.status, answerText(answer)).toBe(201);
      },
    };
  },
} as const;

/** The page has got its answer: the form is gone, or it is a new one. */
async function expectSettled({ number }: FormOfScenario): Promise<void> {
  const isOpen = () => number.evaluateAll((fields) => fields.every((field) => !field.matches(':disabled, [readonly]')));
  await expect.poll(isOpen, 'the page has got its answer').toBe(true);
}

/** Everything that belongs to the document: nothing of it can be changed, or all of it can. */
async function expectEditable({ pages, number, choices }: FormOfScenario, isEditable: boolean): Promise<void> {
  await expect.poll(() => number.isEditable(), { timeout: SILENT_SERVER_TIMEOUT_MS }).toBe(isEditable);
  for (const name of choices) {
    await expect.poll(() => pages.isChoiceOpen(name), `the choice ${String(name)}`).toBe(isEditable);
  }
}

for (const [what, prepare] of Object.entries(FORMS)) {
  test.describe(`the form of a ${what}`, () => {
    for (const trouble of ['answer lost', 'server hangs', 'database down'] as const) {
      test(`${trouble}: it can be repeated but not changed, also after loading the page again, and counts once`, async ({ kitchen, page, pageLine }) => {
        const form = await prepare(kitchen, page);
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
        // It is done: neither the unknown outcome nor the draft comes back.
        await expect.poll(() => pages.text()).not.toMatch(/повторить отправку|неизвестно/i);
        await expectSettled(form);
        await form.open();
        await expect.poll(() => pages.isChoiceOpen(WHO)).toBe(true);
      });
    }

    test('two quick taps record it once', async ({ kitchen, page, pageLine }) => {
      const form = await prepare(kitchen, page);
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

    test('a draft is still there after a look at another page and after loading the page again, until it is recorded', async ({ kitchen, page, pageLine }) => {
      const form = await prepare(kitchen, page);
      await form.open();
      await form.fill();
      await form.pages.goTo('journal');
      await form.open();
      await expect(form.number).toHaveValue(form.entered);
      expect(await form.pages.chosen(WHO)).toContain(ANNA);
      await form.open();
      await expect(form.number).toHaveValue(form.entered);

      await form.pages.mainButton.tap();
      await expect.poll(() => form.recorded()).toBe(1);
      expect(pageLine.sent).toHaveLength(1);
      await expectSettled(form);
      await form.expectNoDraft();
    });

    test('an id that is taken by another content: told in words, and the values can go under a new one', async ({ kitchen, page, pageLine }) => {
      const form = await prepare(kitchen, page);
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
      await pages.action(/как нов|новый номер|нов(ая|ый|ое|ую) (документ|рецептур|исправлен|приготовлен)/i).first().tap();
      if ((await form.recorded()) === 0 && (await pages.mainButton.isVisible())) await pages.mainButton.tap();

      await expect.poll(() => form.recorded()).toBe(1);
      expect(pageLine.sent.at(-1)?.body['id']).not.toBe(id);
    });

    test('without a person nothing is sent', async ({ kitchen, page, pageLine }) => {
      const form = await prepare(kitchen, page);
      await form.open();
      await form.number.fill(form.entered);
      const before = await form.pages.text();
      if (await form.pages.mainButton.isEnabled()) await form.pages.mainButton.tap();
      await expect.poll(() => form.pages.text(), 'the page tells what is missing').not.toBe(before);
      expect(pageLine.sent).toEqual([]);
      expect(await form.recorded()).toBe(0);
    });
  });
}

test('the numbers of all three forms: a mistake is named next to its field, and nothing is sent', async ({ kitchen, page, pageLine }) => {
  test.setTimeout(180_000);
  const mistakes = {
    quantity: ['', '0', '-1', '1,5005', '1000000', '1e3', 'abc'],
    price: ['', '-1', '360,005', '10000000', 'abc'],
  };
  for (const [what, prepare] of Object.entries(FORMS)) {
    const form = await prepare(kitchen, page);
    const { pages } = form;
    await form.open();
    const fields = what === 'recipe' ? [pages.output, pages.taken()] : [form.number];
    await form.fill();
    for (const input of fields) {
      await expect(input).toHaveAttribute('inputmode', 'decimal');
      const calm = await pages.textsNear(input);
      const right = await input.inputValue();
      for (const mistake of mistakes[what === 'correction' ? 'price' : 'quantity']) {
        await input.fill(mistake);
        await input.blur();
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
        const message = async () => (await pages.textsNear(input)).filter((text) => !calm.includes(text)).join(' ');
        await expect.poll(message, `a message next to the field of a ${what} "${mistake}"`).toMatch(/[а-яё]{3,}/i);
        expect(pageLine.sent, `nothing is sent with "${mistake}"`).toEqual([]);
      }
      await input.fill(right);
    }
    await pages.mainButton.tap();
    await expect.poll(() => form.recorded(), `the ${what} without mistakes`).toBe(1);
    pageLine.sent.length = 0;
  }
});

test('one ingredient twice and no change of a price are mistakes too', async ({ kitchen, page, pageLine }) => {
  const recipe = await FORMS.recipe(kitchen, page);
  await recipe.open();
  await recipe.fill();
  await recipe.pages.addIngredient();
  await recipe.pages.fillIngredient(recipe.oil, '1', 1);
  if (await recipe.pages.mainButton.isEnabled()) await recipe.pages.mainButton.tap();
  await recipe.pages.expectText(/уже|дважды|два раза|повтор/i);
  expect(pageLine.sent).toEqual([]);

  const correction = await FORMS.correction(kitchen, page);
  await correction.open();
  await correction.pages.choose(WHO, ANNA);
  const before = await correction.pages.text();
  if (await correction.pages.mainButton.isEnabled()) await correction.pages.mainButton.tap();
  await expect.poll(() => correction.pages.text(), 'the page says that nothing has been changed').not.toBe(before);
  expect(pageLine.sent).toEqual([]);
});

test.describe('the moment of a cooking', () => {
  for (const [what, offsetMs] of [['two hours fast', 2 * HOUR_MS], ['two hours slow', -2 * HOUR_MS]] as const) {
    test(`a phone that is ${what} records a cooking of now`, async ({ kitchen, page, pageLine, stock }) => {
      await giveOwnClock(page, offsetMs);
      const form = await FORMS.cooking(kitchen, page);
      await form.open();
      await form.fill();
      await form.pages.mainButton.tap();

      await expect.poll(() => form.recorded()).toBe(1);
      const happenedAt = Date.parse(String(pageLine.sent[0]?.body['happenedAt']));
      expect(Math.abs(happenedAt - databaseClock(stock.container))).toBeLessThan(MINUTE_MS);
    });
  }

  for (const [trouble, words] of [['server silent', /сервер не отвечает/i], ['database down', /база данных недоступна/i]] as const) {
    test(`${trouble} before the sending: nothing is sent, and the form stays open`, async ({ kitchen, page, pageLine }) => {
      const form = await FORMS.cooking(kitchen, page);
      await form.open();
      await form.fill();
      await form.pages.expectText(/9 л/);

      pageLine.breakFor('questions', trouble);
      await form.pages.mainButton.tap();
      await form.pages.expectText(words, SILENT_SERVER_TIMEOUT_MS);
      expect(pageLine.sent, 'nobody has told the time').toEqual([]);
      pageLine.repair();
      await expectEditable(form, true);
      await expect(form.number).toHaveValue('1,5');
      await form.pages.mainButton.tap();
      await expect.poll(() => form.recorded()).toBe(1);
    });
  }
});

test('somebody else has corrected the document meanwhile: the new version is shown, and the entered price is not lost', async ({ kitchen, page, pageLine, stock }) => {
  const [oil, eggs, petr] = await Promise.all([kitchen.goods(), kitchen.goods('piece'), stock.user(PETR)]);
  const receipt = documentOf(stock.newWarehouse(), [documentLine(oil, '9', '250'), documentLine(eggs, '10', '12')]);
  await stock.record('goods_receipt', receipt);
  const pages = new KitchenPages(page, stock.system.webUrl);
  await pages.openCorrection(receipt.id);
  await pages.choose(WHO, ANNA);
  await pages.price(0).fill('261,5');
  const other = await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '255.75', 2: '13.25' }), petr);
  expect(other.status, answerText(other)).toBe(201);

  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);

  await pages.expectText(/уже|измени|исправил/i);
  await pages.expectNoText(/[a-z]+_[a-z]+|сервер не отвечает/i);
  /** What stands on the page, in texts and in fields. */
  const everything = async () => `${await pages.text()} ${(await Promise.all((await pages.main.getByRole('textbox').all()).map((field) => field.inputValue()))).join(' ')}`;
  await expect.poll(everything, 'the price of the new version').toMatch(/255[,.]75/);
  expect(await everything(), 'and the one that has been entered').toMatch(/261[,.]5/);
  expect(await everything(), 'the other line is new too').toMatch(/13[,.]25/);
  expect(await kitchen.api.document(receipt.id)).toMatchObject({ version: 2 });

  await pages.price(0).fill('261,5');
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.api.document(receipt.id)).version).toBe(3);
  expect(await kitchen.api.document(receipt.id), 'nobody has overwritten the other line').toMatchObject({ lines: [{ price: '261.5' }, { price: '13.25' }] });
  expect(pageLine.sent.at(-1)?.body).toMatchObject({ version: 2 });
});

test('the drafts of two corrections are two drafts', async ({ kitchen, page, stock }) => {
  const oil = await kitchen.goods();
  const receipts = ['250', '350'].map((price) => documentOf(stock.newWarehouse(), [documentLine(oil, '9', price)]));
  for (const receipt of receipts) await stock.record('goods_receipt', receipt);
  const [first, second] = receipts;
  if (!first || !second) throw new Error('There are two receipts');
  const pages = new KitchenPages(page, stock.system.webUrl);
  await pages.openCorrection(first.id);
  await pages.price().fill('260');

  await pages.openCorrection(second.id);
  await expect(pages.price()).toHaveValue('350');
  await pages.openCorrection(first.id);
  await expect(pages.price()).toHaveValue('260');
});

test('there is nothing to correct in a cooking or in a document that nobody knows', async ({ kitchen, page, stock }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '9', '250')], { happenedAt: minutesAgo(5) }));
  const cooking = cookingOf(warehouse, recipe, '1');
  expect((await kitchen.api.sendCooking(cooking, await stock.user())).status).toBe(201);
  const pages = new KitchenPages(page, stock.system.webUrl);

  for (const id of [cooking.id, '01990000-0000-4000-8000-00000000dead']) {
    await pages.openCorrection(id);
    await pages.expectText(/нет|нельзя|не найден/i);
    await expect(pages.price()).toHaveCount(0);
    await pages.expectNoText(/сервер не отвечает|загружа|[a-z]+_[a-z]+|undefined/i);
  }
});

test.describe('a tap on «Добавить…» right after a field with a mistake', () => {
  /** A finger does not wait for the page: it goes where the button was before the field was left. */
  async function tapWhereItIs(page: Page, button: Locator): Promise<void> {
    // Not under the bar at the lower edge.
    await button.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const box = await button.boundingBox();
    if (!box) throw new Error('The button is on the screen');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  }

  for (const [address, field] of [
    ['stock/receipt', 'quantity'],
    ['stock/receipt', 'price'],
    ['stock/opening', 'price'],
  ] as const) {
    test(`/${address}: the message at the ${field} does not push the button away from under the finger`, async ({ page, pageLine, stock }) => {
      const pages = new KitchenPages(page, stock.system.webUrl);
      await pages.open(address);
      await pages.choose(ITEM, CHICKEN);
      await pages[field]().fill('9,5005');

      await tapWhereItIs(page, pages.addButton);

      await expect(pages.quantity(1), 'the tap counts').toBeVisible();
      const near = async () => (await pages.textsNear(pages[field]())).join(' ');
      await expect.poll(near, 'and the mistake is told as well').toMatch(/не больше|знак|запят/i);
      expect(pageLine.sent).toEqual([]);
    });
  }

  test('/recipes/new: the same for an ingredient', async ({ kitchen, page, stock }) => {
    const oil = await kitchen.goods();
    const pages = new KitchenPages(page, stock.system.webUrl);
    await pages.open('recipes/new');
    await pages.fillIngredient(oil, '1,5005');

    await tapWhereItIs(page, pages.addButton);

    await expect(pages.taken(1), 'the tap counts').toBeVisible();
    await expect.poll(async () => (await pages.textsNear(pages.taken())).join(' ')).toMatch(/не больше|знак|запят/i);
  });
});

test.describe('on a small phone', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 640 } });

  /** Runs in the page: the middle of the element is on the screen and nothing lies on it. */
  function isOnTop(element: Element): boolean {
    const { left, top, width, height } = element.getBoundingClientRect();
    const found = document.elementFromPoint(left + width / 2, top + height / 2);
    return found !== null && (element.contains(found) || found.contains(element));
  }

  test('the first mistake of a long recipe can be seen after pressing the button, wherever the page was', async ({ kitchen, page, pageLine, stock }) => {
    const goods: Named[] = await kitchen.manyGoods(5);
    const sauce = await kitchen.preparation();
    const pages = new KitchenPages(page, stock.system.webUrl);
    await pages.open('recipes/new');
    await pages.choose(WHO, ANNA);
    await pages.choose(PREPARATION, sauce.name);
    await pages.output.fill('1');
    for (const [index, item] of goods.entries()) {
      if (index > 0) await pages.addIngredient();
      await pages.fillIngredient(item, '1', index);
    }
    await pages.taken(1).fill('1,2005');

    for (let top = 0; top <= 900; top += 150) {
      await page.evaluate((y) => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        window.scrollTo(0, y);
      }, top);
      await pages.mainButton.tap();
      await expect.poll(() => pages.taken(1).evaluate(isOnTop), `the field, the page was at ${top}`).toBe(true);
    }
    await expect(pages.mainButton).toBeInViewport({ ratio: 1 });
    expect(pageLine.sent).toEqual([]);
    await pages.taken(1).fill('1,2');
    await pages.mainButton.tap();
    await expect.poll(async () => (await kitchen.preparationNamed(sauce.name)).recipes).toHaveLength(1);
    await pages.expectText(named(sauce));
  });
});
