import { type AgreedTerm, agreedPriceInForce, recipeInForce } from '@rms/domain';

import type { AgreedPrice } from './ask-suppliers.ts';
import type { Term } from './term.ts';

export interface Consequences {
  /** In force on the first day of the new price, and from then on not any more. */
  readonly replaced?: AgreedPrice;
  /** In force today and begun later than the new one: from its first day on the new one is of no importance. */
  readonly stays?: AgreedPrice;
  /** Nothing is agreed after the last day of the new price. */
  readonly gap?: {
    readonly from: string;
    /** When the next one begins. */
    readonly until?: string;
    /** It would be in force then without the new one, and it does not come back. */
    readonly earlier?: AgreedPrice;
  };
}

const DAY_MS = 24 * 3_600_000;
/** There is no day after it with four digits. Some people write it for «without an end». */
const LAST_DAY = '9999-12-31';

function dayAfter(day: string): string {
  return new Date(Date.parse(day) + DAY_MS).toISOString().slice(0, 'YYYY-MM-DD'.length);
}

/** By the rule of the server. */
function findInForce(known: readonly AgreedPrice[], day: string): AgreedPrice | undefined {
  return agreedPriceInForce(inOrder(known), day)?.agreed;
}

/** The page does not know the order of recording, and it needs none: no two of these begin on the same day. */
function inOrder(known: readonly AgreedPrice[]) {
  return known.map((agreed, index) => ({ validFrom: agreed.validFrom, validTo: agreed.validTo, recordingOrder: index, agreed }));
}

function findGap(known: readonly AgreedPrice[], next: Term, today: string): Consequences['gap'] {
  if (next.validTo === null || next.validTo >= LAST_DAY) return undefined;
  const from = dayAfter(next.validTo);
  const added: AgreedTerm = { ...next, recordingOrder: known.length };
  if (recipeInForce<AgreedTerm>([...inOrder(known), added], from) !== added) return undefined;
  const until = known.map(({ validFrom }) => validFrom).filter((day) => day > from).toSorted()[0];
  if (until !== undefined && until <= today) return undefined;
  const earlier = findInForce(known, from);
  return { from, ...(until !== undefined && { until }), ...(earlier && { earlier }) };
}

/**
 * What a new price does to the prices of the same item that the page knows: the one in force today and later ones. What the
 * page does not know it does not promise.
 */
export function foresee(known: readonly AgreedPrice[], next: Term, today: string): Consequences {
  const replaced = findInForce(known, next.validFrom);
  const current = findInForce(known, today);
  const stays = current && current.validFrom > next.validFrom ? current : undefined;
  const gap = findGap(known, next, today);
  return { ...(replaced && { replaced }), ...(stays && { stays }), ...(gap && { gap }) };
}
