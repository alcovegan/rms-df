import { expect, test } from 'vitest';

import { correctionTexts } from './texts.ts';

test('a correction that changes no cost does not guess why: the goods may well be there', () => {
  expect(correctionTexts.nothingFollows).toBe('Стоимость остатков от этого не изменилась.');
});
