import { expect, test } from 'vitest';

import { describePersonChange, describeUnsent, describeWait } from './texts.ts';

test.each([
  [1, '1 минуту'],
  [60, '1 минуту'],
  [61, '2 минуты'],
  [240, '4 минуты'],
  [300, '5 минут'],
  [900, '15 минут'],
])('%d seconds are «через %s»', (seconds, words) => {
  expect(describeWait(seconds)).toBe(`Слишком много попыток. Попробуйте через ${words}.`);
});

test('what was not sent is named before anybody signs out', () => {
  expect(describeUnsent(['goods_receipt'])).toBe('Не отправлено: приёмка. Запись дождётся вас в этой вкладке.');
  expect(describeUnsent(['cooking', 'goods_receipt'])).toBe('Не отправлено: приготовление, приёмка. Запись дождётся вас в этой вкладке.');
});

test('the journal says what was corrected', () => {
  expect(describePersonChange({ field: 'name', from: 'Анна', to: 'Анна Волкова' })).toBe('Имя исправлено: было «Анна», стало «Анна Волкова»');
  expect(describePersonChange({ field: 'phone', from: null, to: '+79001234567' })).toBe('Номер исправлен: не было, стал +7 900 123-45-67');
});
