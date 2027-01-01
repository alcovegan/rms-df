import { expect, test } from 'vitest';

import { formatPhone, readPhone } from './phone.ts';

test.each([
  '+79001234567',
  '+7 900 123-45-67',
  '8 (900) 1234567',
  '8-900-123-45-67',
  '7 900 123 45 67',
  '900.123.45.67',
  '  +7\u00A0(900)\u2009123\u201145\u201167 ',
  '\u202A+7 900 123-45-67\u202C',
])('%j is one and the same number', (text) => {
  expect(readPhone(text)).toBe('+79001234567');
});

test.each([
  ['+375 29 123-45-67', '+375291234567'],
  ['+1 (212) 555-0100', '+12125550100'],
  ['+12345678', '+12345678'],
  ['+123456789012345', '+123456789012345'],
  ['8 000 000-01-01', '+70000000101'],
])('%j is %s', (text, phone) => {
  expect(readPhone(text)).toBe(phone);
});

test.each([
  ['nothing', ''],
  ['only signs', '+() -'],
  ['a name', 'Анна'],
  ['ten digits that do not begin with 9', '8001234567'],
  ['another country without a plus', '375291234567'],
  ['seven digits', '+1234567'],
  ['sixteen digits', '+1234567890123456'],
  ['a plus in the middle', '7+9001234567'],
  ['two pluses', '++79001234567'],
  ['a letter inside', '+7 900 123-45-6a'],
  ['a country that begins with a zero', '+079001234567'],
  ['digits that are not ours', '+٧٩٠٠١٢٣٤٥٦٧'],
  ['a Russian number without its last digit', '+7 900 123-45-6'],
  ['a Russian number with one digit too many', '+7 900 123-45-678'],
])('%s is no number: %j', (_what, text) => {
  expect(readPhone(text)).toBeUndefined();
});

test.each([
  ['+79001234567', '+7 900 123-45-67'],
  ['+375291234567', '+375291234567'],
])('%s is shown as %s', (phone, shown) => {
  expect(formatPhone(phone)).toBe(shown);
  expect(readPhone(shown)).toBe(phone);
});
