import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { type AgreedTerm, agreedPriceInForce, agreedPricesFrom } from './index.ts';

const TODAY = '2026-03-10';

/** `[first day, last day, name]`, recorded in the order of the list. */
type Fact = readonly [validFrom: string, validTo: string | null, name: string];
type Named = AgreedTerm & { readonly name: string };

function termsOf(facts: readonly Fact[]): Named[] {
  return facts.map(([validFrom, validTo, name], index) => ({ validFrom, validTo, name, recordingOrder: index + 1 }));
}

describe('the agreed price in force', () => {
  test.each<[string, readonly Fact[], string | undefined]>([
    ['nothing is agreed', [], undefined],
    ['it begins today', [[TODAY, null, 'one']], 'one'],
    ['today is its only day', [[TODAY, TODAY, 'one']], 'one'],
    ['yesterday was its last day', [['2026-03-01', '2026-03-09', 'one']], undefined],
    ['it begins tomorrow', [['2026-03-11', null, 'one']], undefined],
    ['a later beginning wins, whatever was recorded first', [['2026-03-05', null, 'later'], ['2026-03-01', null, 'earlier']], 'later'],
    ['of the same first day the one recorded later wins', [['2026-03-05', null, 'first'], ['2026-03-05', null, 'second']], 'second'],
    ['the later one is over, and the earlier one does not come back', [['2026-03-01', null, 'earlier'], ['2026-03-05', '2026-03-09', 'later']], undefined],
    ['recorded later for the same first day and over', [['2026-03-05', null, 'first'], ['2026-03-05', '2026-03-09', 'second']], undefined],
  ])('%s', (_what, facts, expected) => {
    expect(agreedPriceInForce(termsOf(facts), TODAY)?.name).toBe(expected);
  });
});

describe('what can be ordered at today and later', () => {
  const namesFrom = (facts: readonly Fact[]) => agreedPricesFrom(termsOf(facts), TODAY).map(({ name }) => name);

  test('the one in force first, then those that begin later by their first day', () => {
    expect(namesFrom([['2026-03-20', null, 'far'], ['2026-03-11', null, 'near'], ['2026-03-01', null, 'now'], ['2026-02-01', null, 'replaced']])).toEqual(['now', 'near', 'far']);
  });

  test('of two that begin on the same later day only the one recorded later', () => {
    expect(namesFrom([['2026-03-11', null, 'first'], ['2026-03-11', '2026-03-11', 'second']])).toEqual(['second']);
  });

  test('a price that is over is left out, and what begins later stays', () => {
    expect(namesFrom([['2026-03-01', '2026-03-02', 'over'], ['2026-03-11', null, 'next']])).toEqual(['next']);
  });

  const DAYS = ['2026-03-08', '2026-03-09', TODAY, '2026-03-11', '2026-03-12'];
  const randomFact = fc
    .tuple(fc.constantFrom(...DAYS), fc.option(fc.constantFrom(...DAYS)), fc.string())
    .filter(([from, to]) => to === null || to >= from);

  test('on random days: exactly the winners of today and of every later first day', async () => {
    await fc.assert(
      fc.property(fc.array(randomFact, { maxLength: 6 }), (facts) => {
        const terms = termsOf(facts);
        /** Another way: asks the rule for every single day. */
        const expected = [TODAY, ...DAYS.filter((day) => day > TODAY && terms.some(({ validFrom }) => validFrom === day))].flatMap((day) => {
          const [winner] = terms
            .filter(({ validFrom }) => validFrom <= day)
            .toSorted((one, other) => (one.validFrom === other.validFrom ? other.recordingOrder - one.recordingOrder : one.validFrom < other.validFrom ? 1 : -1));
          return winner && (winner.validTo === null || winner.validTo >= day) ? [winner] : [];
        });
        expect(agreedPricesFrom(terms, TODAY)).toEqual(expected);
      }),
    );
  });
});
