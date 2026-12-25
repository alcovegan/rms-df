import { RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoment } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { documentForms } from '@/stock/document-forms.ts';
import { rememberWarehouse } from '@/stock/remembered-warehouse.ts';

import type { Order } from './ask-orders.ts';
import { isLacking } from './differences.ts';
import { OrderDifferences } from './OrderDifferences.tsx';
import { purchasesTexts as texts } from './texts.ts';

/** The form of the receipt gets the order before its page opens. A draft of another receipt stays, and the page says so. */
function beginReceipt(order: Order): void {
  if (documentForms.goods_receipt.beginOrder(order)) rememberWarehouse(order.warehouse.id);
}

export function OrderCard({ order, now }: { readonly order: Order; readonly now: Date }) {
  const { supplier, warehouse, at, userName, receipts, state } = order;
  const isWaiting = state === 'waiting';
  return (
    <article>
      <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex flex-col gap-x-6 gap-y-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 text-[15px] text-muted-foreground">
            <h3 className="text-lg leading-snug font-medium tracking-tight text-foreground wrap-anywhere">{supplier.name}</h3>
            <p className="wrap-anywhere">{warehouse.name}</p>
            <p className="wrap-anywhere">
              {texts.orderedAt} <span className="num">{formatMoment(at, now)}</span>, {userName}
            </p>
            {receipts.map(({ documentId, happenedAt, userName: receiver }) => (
              <p key={documentId} className="wrap-anywhere">
                {texts.receivedAt} <span className="num">{formatMoment(happenedAt, now)}</span>, {receiver}
              </p>
            ))}
          </div>
          {isLacking(order) && (
            <AppLink href={RECEIPT_ADDRESS} onClickCapture={() => beginReceipt(order)} className={cn(isWaiting ? mainButton : secondButton, 'shrink-0')}>
              {isWaiting ? texts.receive : texts.receiveRest}
            </AppLink>
          )}
        </div>
        <OrderDifferences order={order} />
      </Card>
    </article>
  );
}
