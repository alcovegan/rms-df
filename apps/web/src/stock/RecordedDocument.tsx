import { CircleCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';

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
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  const { recorded, next } = documentTexts[kind];

  return (
    <>
      <Card className="gap-5 bg-hero p-5 text-hero-foreground ring-0 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-hero-foreground text-hero">
            <CircleCheck aria-hidden className="size-5" />
          </span>
          <h2 ref={heading} tabIndex={-1} className="text-xl leading-snug font-medium tracking-tight outline-none">
            {recorded}
          </h2>
        </div>
        <ul className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.stockItemId} className="flex flex-col gap-2 border-t border-current/15 pt-4">
              <p className="text-base leading-snug font-medium wrap-anywhere">{item.name}</p>
              <ItemChange kind={kind} sent={sent} item={item} />
            </li>
          ))}
        </ul>
      </Card>
      <div className="flex flex-col gap-2 pb-12 sm:flex-row">
        <button type="button" onClick={onNext} className={mainButton}>
          {next}
        </button>
        <AppLink href={STOCK_ADDRESS} className={secondButton}>
          {formTexts.openStock}
        </AppLink>
      </div>
    </>
  );
}

function ItemChange({ kind, sent, item }: { readonly kind: DocumentKind; readonly sent: SentDocument; readonly item: StockRow }) {
  const { unit, quantity, averagePrice } = item;
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2">
      {kind === 'goods_receipt' && (
        <Value name={formTexts.before} value={formatQuantity(toExactNumber(quantityBefore(sent.body, item)), unit)} />
      )}
      <Value name={kind === 'goods_receipt' ? formTexts.after : formTexts.inStock} value={formatQuantity(quantity, unit)} />
      {averagePrice !== null && <Value name={formTexts.average} value={formatAveragePrice(averagePrice, unit)} />}
    </dl>
  );
}

function Value({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div>
      <dt className="text-sm">{name}</dt>
      <dd className="num text-[17px] font-medium">{value}</dd>
    </div>
  );
}
