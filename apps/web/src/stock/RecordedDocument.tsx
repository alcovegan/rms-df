import { useState } from 'react';

import { COUNT_ADDRESS, PURCHASES_ADDRESS, STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { RecordedCard, RecordedItem, RecordedItems, RecordedValue } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatDayAndTime } from '@/lib/format.ts';
import { ComparedReceipt } from '@/purchases/ComparedReceipt.tsx';
import { orderChoiceTexts } from '@/purchases/texts.ts';
import { useRights } from '@/session/person-context.ts';
import { useOpens } from '@/use-opens.ts';

import type { RecordedRow } from './ask-stock.ts';
import { describeCountedAfter } from './describe-arrival.ts';
import { type DocumentKind, quantityBefore, toExactNumber } from './entered-document.ts';
import { formatAveragePrice, formatQuantity } from './format.ts';
import type { SentDocument } from './send-document.ts';
import { arrivalTexts, documentTexts, formTexts } from './texts.ts';
import { findKnownWarehouse } from './use-choices.ts';

interface RecordedDocumentProps {
  readonly kind: DocumentKind;
  readonly sent: SentDocument;
  /** Undefined for somebody who does not see the stock: then there is nothing to tell but that it is recorded. */
  readonly items?: readonly RecordedRow[] | undefined;
  /** The goods came before the moment of the recording. */
  readonly isEarlier: boolean;
  readonly onNext: () => void;
}

/** What has become of the stock, in the numbers of the server. */
export function RecordedDocument({ kind, sent, items, isEarlier, onNext }: RecordedDocumentProps) {
  const { recorded, next } = documentTexts[kind];
  const { id, purchaseOrderId, happenedAt } = sent.body;
  const [now] = useState(() => new Date());
  const warehouse = findKnownWarehouse(sent.body.warehouseId);
  const opens = useOpens();
  const seesOrders = useRights().may('purchase_orders', 'sees', warehouse?.venueId);
  const seesStock = opens(STOCK_ADDRESS, warehouse?.venueId);
  return (
    <RecordedCard
      heading={recorded}
      more={purchaseOrderId && seesOrders && <ComparedReceipt orderId={purchaseOrderId} documentId={id} />}
      actions={
        <>
          <button type="button" onClick={onNext} className={mainButton}>
            {next}
          </button>
          <AppLink href={STOCK_ADDRESS} where={warehouse?.venueId} className={secondButton}>
            {formTexts.openStock}
          </AppLink>
          {(purchaseOrderId || !seesStock) && (
            <AppLink href={PURCHASES_ADDRESS} className={secondButton}>
              {orderChoiceTexts.openPurchases}
            </AppLink>
          )}
        </>
      }
    >
      {isEarlier && (
        <p className="text-[15px]">
          {arrivalTexts.came} {formatDayAndTime(happenedAt, now)}
        </p>
      )}
      {items && (
        <RecordedItems>
          {items.map((item) => (
            <RecordedItem key={item.stockItemId} name={item.name} note={item.countedAfter ? describeCountedAfter(item.countedAfter, now, opens(COUNT_ADDRESS, warehouse?.venueId)) : undefined}>
              <ItemChange kind={kind} sent={sent} item={item} />
            </RecordedItem>
          ))}
        </RecordedItems>
      )}
      {kind === 'goods_receipt' && !purchaseOrderId && seesOrders && <p className="text-[15px] text-pretty">{orderChoiceTexts.recordedOffAgreement}</p>}
    </RecordedCard>
  );
}

function ItemChange({ kind, sent, item }: { readonly kind: DocumentKind; readonly sent: SentDocument; readonly item: RecordedRow }) {
  const { unit, quantity, averagePrice } = item;
  // Counted since: nobody can tell what there was before the receipt, and it has not changed what there is now.
  const isAdded = kind === 'goods_receipt' && !item.countedAfter;
  return (
    <>
      {isAdded && <RecordedValue name={formTexts.before} value={formatQuantity(toExactNumber(quantityBefore(sent.body, item)), unit)} />}
      <RecordedValue name={isAdded ? formTexts.after : formTexts.inStock} value={formatQuantity(quantity, unit)} />
      {averagePrice !== null && <RecordedValue name={formTexts.average} value={formatAveragePrice(averagePrice, unit)} />}
    </>
  );
}
