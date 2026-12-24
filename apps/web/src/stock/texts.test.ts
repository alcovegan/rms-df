import { expect, test } from 'vitest';

import { formTexts, refusalTexts } from './texts.ts';

test('goods that were counted after they had come: the page does not lead to counting them twice', () => {
  const { heading, explanation } = refusalTexts.before_first_stocktake;

  expect(`${heading}. ${explanation}`, 'time makes the refusal go away, but not the mistake').not.toMatch(/подожд|минут/i);
  expect(explanation).toMatch(/уже/);
  expect(explanation, 'the button that helps').toContain(`«${formTexts.clear}»`);
});
