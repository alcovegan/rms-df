import { PURCHASES_ADDRESS, STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { RecordedCard, RecordedItem, RecordedItems, RecordedValue } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { ComparedReceipt } from '@/purchases/ComparedReceipt.tsx';
import { orderChoiceTexts } from '@/purchases/texts.ts';

import type { StockRow } from './ask-stock.ts';
import { type DocumentKind, quantityBefore, toExactNumber } from './entered-document.ts';
import { formatAveragePrice, formatQuantity } from './format.ts';
import type { SentDocument } from './send-document.ts';
import { documentTexts, formTexts } from './texts.ts';

interface RecordedDocumentProps {
  readonly kind: DocumentKind;
  readonly sent: SentDocument;
  readonly items: readonly StockRow[];
  readonly onNext: () => void;
}

/** What has become of the stock, in the numbers of the server. */
export function RecordedDocument({ kind, sent, items, onNext }: RecordedDocumentProps) {
  const { recorded, next } = documentTexts[kind];
  const { id, purchaseOrderId } = sent.body;
  return (
    <RecordedCard
      heading={recorded}
      more={purchaseOrderId && <ComparedReceipt orderId={purchaseOrderId} documentId={id} />}
      actions={
        <>
          <button type="button" onClick={onNext} className={mainButton}>
            {next}
          </button>
          <AppLink href={STOCK_ADDRESS} className={secondButton}>
            {formTexts.openStock}
          </AppLink>
          {purchaseOrderId && (
            <AppLink href={PURCHASES_ADDRESS} className={secondButton}>
              {orderChoiceTexts.openPurchases}
            </AppLink>
          )}
        </>
      }
    >
      <RecordedItems>
        {items.map((item) => (
          <RecordedItem key={item.stockItemId} name={item.name}>
            <ItemChange kind={kind} sent={sent} item={item} />
          </RecordedItem>
        ))}
      </RecordedItems>
      {kind === 'goods_receipt' && !purchaseOrderId && <p className="text-[15px] text-pretty">{orderChoiceTexts.recordedOffAgreement}</p>}
    </RecordedCard>
  );
}

function ItemChange({ kind, sent, item }: { readonly kind: DocumentKind; readonly sent: SentDocument; readonly item: StockRow }) {
  const { unit, quantity, averagePrice } = item;
  const isReceipt = kind === 'goods_receipt';
  return (
    <>
      {isReceipt && <RecordedValue name={formTexts.before} value={formatQuantity(toExactNumber(quantityBefore(sent.body, item)), unit)} />}
      <RecordedValue name={isReceipt ? formTexts.after : formTexts.inStock} value={formatQuantity(quantity, unit)} />
      {averagePrice !== null && <RecordedValue name={formTexts.average} value={formatAveragePrice(averagePrice, unit)} />}
    </>
  );
}
