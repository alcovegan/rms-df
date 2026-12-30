import type { BrowserContext } from '@playwright/test';

import { attachOutputOnFailure, test } from '../../support/fixtures.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { CaesarPath, COMPUTER, PHONE, startWithGroup } from './caesar-path.js';

/**
 * S1, S2, S3, S5 and S59 in a row on one database, the way people go it. The page is opened once and stays open: what it
 * remembers from one step has to be right in the next one. Each width has a system of its own, and both may run at once.
 */
test.describe.configure({ mode: 'parallel' });

const WINDOWS = { phone: PHONE, computer: COMPUTER } as const;

for (const [name, window] of Object.entries(WINDOWS)) {
  test.describe(`the whole path on a ${name}`, () => {
    test.describe.configure({ mode: 'serial', timeout: 90_000 });

    let stock: StockSystem | undefined;
    let context: BrowserContext | undefined;
    let begun: CaesarPath | undefined;

    test.beforeAll(async ({ browser, checkout }) => {
      test.setTimeout(START_TIMEOUT_MS);
      stock = await startWithGroup(checkout);
      context = await browser.newContext(window);
      begun = await CaesarPath.begin(await context.newPage(), stock, name);
    });
    test.afterEach(async ({}, testInfo) => {
      if (stock) await attachOutputOnFailure(testInfo, stock.system);
    });
    test.afterAll(async () => {
      await begun?.line.disconnect();
      await context?.close();
      stock?.system.destroy();
    });

    const path = (): CaesarPath => {
      if (!begun) throw new Error('The path has not begun');
      return begun;
    };

    test('1. the opening stock: 5 kg of chicken at 340, and the ingredients of the sauce for 600', () => path().openingStock());
    test('2. an agreed price of 350 and an order of 10 kg', () => path().agreeAndOrder());
    test('3. S1: 9.5 kg come at 360, so 0.5 kg less and 10 roubles dearer, and there are 14.5 kg at 353.10', () => path().receive());
    test('4. S2: 2 kg of sauce at 300, and its ingredients are gone', () => path().cook());
    test('5. S3: ten portions for 4500 have cost 619.66, that is 13.8 %, and 13 kg and 1.7 kg are left', () => path().sell());
    test('6. S5: at a target of 13 % yesterday has cost 34.66 more, and that opens to ten sales and to the receipt', () => path().lookInTheMorning());
    test('7. S59: 12.2 kg are counted, and the 282.48 that are missing stand beside the same overspend', () => path().count());
    test('8. the journal tells all of it in order, with the names of the people', () => path().readJournal());
  });
}
