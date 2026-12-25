import { useCallback } from 'react';

import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { type Memory, useQuestion } from '@/lib/use-question.ts';

import { askOrder, type Order } from './ask-orders.ts';
import { OrderDifferences } from './OrderDifferences.tsx';
import { orderChoiceTexts as texts } from './texts.ts';

const memory: Memory<{ readonly order: Order | undefined }> = { data: undefined };
/** Somebody may correct a price or receive the rest while this page is open. */
const PAUSE_MS = 10_000;

/** What the order of a receipt that has just been recorded differs in now, in the numbers of the server. */
export function ComparedReceipt({ orderId, documentId }: { readonly orderId: string; readonly documentId: string }) {
  const ask = useCallback(() => askOrder(fetch, orderId), [orderId]);
  const { state, data } = useQuestion(memory, ask, PAUSE_MS);
  // The memory may still have another order, or this one from before the receipt.
  const order = data?.order?.receipts.some((receipt) => receipt.documentId === documentId) ? data.order : undefined;
  if (!order) return state === 'server-down' || state === 'database-down' ? <ConnectionNotice state={state} /> : <LoadingCard text={texts.loading} />;
  return (
    <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
      <h2 className="text-lg leading-snug font-medium tracking-tight wrap-anywhere">
        {texts.compared}: {order.supplier.name}
      </h2>
      <OrderDifferences order={order} />
    </Card>
  );
}
