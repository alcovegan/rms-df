import { expect, type Locator } from '@playwright/test';

import { openPage } from './open-page.js';
import type { Named } from './stock-api.js';
import { shownQuantity, StockPages } from './stock-pages.js';

/** Fields of ticket 07 by the words of their labels. */
export const PREPARATION = /заготовк|что готов|что приготов/i;
export const INGREDIENT = /ингредиент|товар/i;
const MADE = /сколько получилось/i;
const OUTPUT = /сколько получается/i;
const TAKEN = /сколько взять/i;
const VALID_FROM = /действует с|с какого дня|с какой даты/i;
const REMOVE = /удал|убра/i;
const ADD = /добав|ещё/i;

export const CORRECTION_HEADING = 'Исправление цены';

/** A name as it stands in a text, with all of its quotes and points. */
export function named({ name }: Pick<Named, 'name'>): RegExp {
  return new RegExp(name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`), 'i');
}

/** Pages of ticket 07 on top of those of ticket 05. */
export class KitchenPages extends StockPages {
  get made(): Locator {
    return this.main.getByRole('textbox', { name: MADE });
  }

  get output(): Locator {
    return this.main.getByRole('textbox', { name: OUTPUT });
  }

  get validFrom(): Locator {
    return this.main.getByLabel(VALID_FROM);
  }

  taken(index = 0): Locator {
    return this.main.getByRole('textbox', { name: TAKEN }).nth(index);
  }

  get takenCount(): Promise<number> {
    return this.main.getByRole('textbox', { name: TAKEN }).count();
  }

  get addButton(): Locator {
    return this.main.getByRole('button', { name: ADD });
  }

  async addIngredient(): Promise<void> {
    const before = await this.takenCount;
    await this.addButton.click();
    await expect(this.taken(before)).toBeVisible();
  }

  async removeIngredient(index: number): Promise<void> {
    const before = await this.takenCount;
    await this.main.getByRole('button', { name: REMOVE }).nth(index).click();
    await expect(this.taken(before - 1)).toHaveCount(0);
  }

  async fillIngredient(item: Pick<Named, 'name'>, quantity: string, index = 0): Promise<void> {
    await this.choose(INGREDIENT, item.name, index);
    await this.taken(index).fill(quantity);
  }

  /** What the form of a recipe says about its ingredients: the name of the chosen item by the entered quantity. */
  async enteredIngredients(): Promise<string[]> {
    const indices = Array.from({ length: await this.takenCount }, (_, index) => index);
    const entered = await Promise.all(
      indices.map(async (index) => `${await this.chosen(INGREDIENT, index)} ${(await this.taken(index).inputValue()).replace(',', '.')}`),
    );
    return entered.toSorted();
  }

  /** Everything that a list lets a person choose. */
  async offered(name: RegExp, index = 0): Promise<string> {
    const field = this.choice(name, index);
    await expect(field).toBeVisible();
    if ((await field.evaluate((element) => element.tagName)) === 'SELECT') return (await field.locator('option').allTextContents()).join('; ');
    await field.click();
    const options = this.page.getByRole('option').or(this.page.getByRole('radio'));
    await expect(options.first()).toBeVisible();
    const texts = await options.evaluateAll((elements) => elements.map((element) => element.closest('label')?.textContent ?? element.textContent ?? ''));
    await this.page.keyboard.press('Escape');
    return texts.join('; ');
  }

  async openCorrection(documentId: string): Promise<void> {
    await openPage(this.page, `${this.webUrl}stock/correction/${documentId}`);
    await expect(this.correctionHeading).toBeVisible();
  }

  get correctionHeading(): Locator {
    return this.page.getByRole('heading', { name: CORRECTION_HEADING, level: 1 });
  }

  /** The link of an entry of the journal that leads to the correction of its document. */
  correctionLink(documentId: string): Locator {
    return this.main.locator(`a[href$="/stock/correction/${documentId}"]`).first();
  }

  /** What will be taken: the name, how much is needed and how much is there, close together. */
  async expectNeed(item: Named & { readonly unit: string }, needed: string, available: string): Promise<void> {
    await this.waitForBlock([named(item), shownQuantity(needed, item.unit), shownQuantity(available, item.unit)]);
  }

  /** Buttons that hide something, one after the other, until the page shows what is wanted. */
  async reveal(wanted: RegExp): Promise<void> {
    const covers = this.main.locator('summary, button[aria-expanded="false"]');
    await expect
      .poll(
        async () => {
          if (wanted.test(await this.text())) return true;
          for (const cover of await covers.all()) {
            const isClosed = await cover.evaluate((element) => !(element.parentElement instanceof HTMLDetailsElement && element.parentElement.open));
            if (isClosed) await cover.click();
          }
          return wanted.test(await this.text());
        },
        { message: `the page opens ${String(wanted)}` },
      )
      .toBe(true);
  }
}
