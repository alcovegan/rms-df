import { expect, test } from 'vitest';

import { planPart } from './scenario-parts.ts';

const CHECKS = { path: 'scenarios/a/02-checks', ticket: 'a/02' };
const PRODUCT = { path: 'scenarios/a/03-product', ticket: 'a/03' };
const LONG = ['scenarios/a/02-checks/one.spec.ts', 'scenarios/a/02-checks/two.spec.ts'];
const plan = (part: string, folders = [CHECKS, PRODUCT]) => planPart(part, folders, LONG);

test('the first parts take a long file each, the others divide the rest', () => {
  expect(['1/5', '2/5', '3/5', '4/5', '5/5'].map((part) => plan(part))).toEqual([
    { only: LONG[0] },
    { only: LONG[1] },
    { shard: '1/3', without: LONG },
    { shard: '2/3', without: LONG },
    { shard: '3/3', without: LONG },
  ]);
});

test('a long file whose folder is not run takes no part', () => {
  expect(plan('1/3', [PRODUCT])).toEqual({ shard: '1/3', without: [] });
});

test.each(['1/1', '2/2'])('too few parts divide everything: %s', (part) => {
  expect(plan(part)).toEqual({ shard: part, without: [] });
});

test('what is no part is passed on, so that Playwright refuses it', () => {
  expect(plan('third')).toEqual({ shard: 'third', without: [] });
});
