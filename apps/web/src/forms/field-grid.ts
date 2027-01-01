import { usePerson } from '../session/use-session.ts';

const TWO = 'md:grid-cols-2';
/** All in one row. Where that is too narrow for names, the first one has a row of its own. */
const THREE = 'md:grid-cols-2 md:max-lg:*:first:col-span-2 lg:grid-cols-3';

/*
 * How the fields at the head of a form stand beside each other, so that no field leaves an empty place beside it. On a phone
 * they always stand below each other.
 */
const GRIDS = {
  /** As on the page of the stock: across the whole card the arrow of a choice would stand far away from its name. */
  1: 'lg:*:max-w-xl',
  2: TWO,
  3: THREE,
  /** The name of a dish is long, a day and a quantity are not. */
  recipe: 'md:grid-cols-2 md:max-lg:*:first:col-span-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]',
  /** Two long ones, and three short ones below. */
  5: 'md:grid-cols-6 md:*:col-span-3 md:*:nth-[n+3]:col-span-2',
  /** Three, the brands over the whole width, and then the warehouse with or without its owner. */
  venue: `${THREE} md:*:nth-5:last:col-span-full lg:*:nth-5:last:max-w-xl lg:*:nth-6:col-span-2`,
} as const;

/** `fields`: how many the form has, or which form it is. TEMPORARY, ticket 18, step C: without a person «Кто» is one more, and then it looks as before. */
export function useFieldGrid(fields: keyof typeof GRIDS): string {
  return usePerson() ? GRIDS[fields] : TWO;
}
