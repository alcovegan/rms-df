import { expectInPlace } from '../../support/in-place.js';
import * as prepared from '../../support/prepared-structure.js';
import { findNeedlessWraps, measureWidth, PHONE_WIDTH } from '../../support/readability.js';
import { StructurePages } from '../../support/structure-pages.js';
import { expect, test } from '../../support/structure-system.js';

/** Everything as wide as the header, without a scroll to the side, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

for (const width of [PHONE_WIDTH, 1024, 1440]) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('the structure and its forms are in their place', async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ '/api/structure': prepared.FULL_STRUCTURE });
      const pages = new StructurePages(page, stock.system.webUrl);
      const views = {
        'the structure': async () => {
          await pages.openStructure();
          await pages.expectText(/Северск/);
        },
        'a new venue': async () => {
          await pages.openForm('venue');
          await expect(pages.brandBox('Лапоть Блины')).toBeVisible();
        },
        'a new warehouse': async () => {
          await pages.openForm('warehouse');
          await expect(pages.choice(/где|заведени/i)).toBeVisible();
        },
        'the correction of a venue': async () => {
          await pages.openForm('venue', prepared.VENUE.id);
          await expect(pages.nameField).toHaveValue(prepared.VENUE.name);
        },
      };
      for (const [what, show] of Object.entries(views)) {
        await show();
        if (width === PHONE_WIDTH) {
          const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
          expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
          expect.soft(cutTexts, what).toEqual([]);
        } else {
          await expectInPlace(page, `${what}, ${width}`);
          expect.soft(await findNeedlessWraps(page), what).toEqual([]);
        }
      }
    });
  });
}
