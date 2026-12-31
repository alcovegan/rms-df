import { expect, test } from 'vitest';

import { newPartAddress, partAddress, partInAddress, STRUCTURE_KINDS } from './addresses.ts';

const ID = '019b7000-0000-7000-8000-000000000301';

test.each(STRUCTURE_KINDS)('the forms of a %s have addresses of their own', (kind) => {
  expect(partInAddress(newPartAddress(kind))).toEqual({ kind, id: undefined });
  expect(partInAddress(partAddress(kind, ID))).toEqual({ kind, id: ID });
});

test.each(['/structure', '/structure/new', '/structure/new/shop', '/structure/venue', '/structure/venue/', '/structure/shop/1', '/structure/new/venue/1', '/'])('%s names no form', (address) => {
  expect(partInAddress(address)).toBeUndefined();
});
