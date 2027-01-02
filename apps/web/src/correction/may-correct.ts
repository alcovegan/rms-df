import type { MovementKind } from '@rms/domain';

import type { Rights, Where } from '../session/person-context.ts';

/** Whoever may record a document may also correct its prices. The form is one for both kinds, so its address alone does not tell which of them it is. */
export function mayCorrect(may: Rights['may'], kind: MovementKind, where: Where): boolean {
  return may(kind === 'goods_receipt' ? 'goods_receipts' : 'stock', 'decides', where);
}
