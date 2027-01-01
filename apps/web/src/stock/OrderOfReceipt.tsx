import { CircleHelp, FilePen, PackageCheck, PackageX, Undo2 } from 'lucide-react';

import { InfoCard } from '@/components/InfoCard.tsx';
import { Notice } from '@/components/Notice.tsx';
import { Card } from '@/components/ui/card.tsx';
import { secondButton } from '@/lib/button-look.ts';
import { formatMoment } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { Order, OrderLine } from '@/purchases/ask-orders.ts';
import { hasCome } from '@/purchases/differences.ts';
import { describeMoment } from '@/purchases/order-choices.ts';
import { describePostponedOrder, orderChoiceTexts as texts } from '@/purchases/texts.ts';

import { formatPrice, formatQuantity } from './format.ts';

/** What the page of a receipt knows about the orders that can be received. */
export interface ReceivableOrders {
  readonly orders: readonly Order[];
  /** «Сегодня» in their names means this moment. */
  readonly now: Date;
}

/** «Заказано 10 кг, договорились по 350 ₽/кг, уже привезли 6 кг». Only told: what has come has to be counted. */
export function OrderedAmount({ line }: { readonly line: OrderLine }) {
  const { quantity, unit, agreedPrice, received } = line;
  return (
    <p className="text-[15px] text-muted-foreground tabular-nums">
      {texts.ordered} {formatQuantity(quantity, unit)}, {texts.agreed}&nbsp;<span className="num">{formatPrice(agreedPrice, unit)}</span>
      {hasCome(line) && `, ${texts.alreadyCame} ${formatQuantity(received, unit)}`}
    </p>
  );
}

interface OrderHintProps {
  /** The chosen one. */
  readonly order: Order | undefined;
  readonly now: Date;
  readonly isOrderOffered: boolean;
}

/** What the choice of an order means: below it, and on a wide screen beside it or, if nothing stands beside it, over the whole width. */
export function OrderHint({ order, now, isOrderOffered }: OrderHintProps) {
  return (
    <p className="px-1 text-[15px] leading-snug text-pretty text-muted-foreground md:self-center md:odd:col-span-2">
      {order ? `${texts.orderOf} ${formatMoment(order.at, now)}. ${texts.count}` : `${isOrderOffered ? `${texts.waitingHere} ` : ''}${texts.offAgreement}`}
    </p>
  );
}

interface NotComeProps {
  readonly lines: readonly OrderLine[];
  /** Undefined while nothing may be changed. */
  readonly onReturn: ((stockItemId: string) => void) | undefined;
}

/** Ordered items without a line: a removed line is a statement, and a slip of the thumb can be taken back. */
export function NotCome({ lines, onReturn }: NotComeProps) {
  return (
    <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
      <ul className="flex flex-col gap-3">
        {lines.map((line) => (
          <li key={line.stockItemId} className="flex items-center justify-between gap-3 not-first:border-t not-first:pt-3">
            <div className="flex min-w-0 gap-3">
              <PackageX aria-hidden className="mt-0.5 size-5 shrink-0 text-bad" />
              <div className="min-w-0">
                <p className="text-base leading-snug font-medium wrap-anywhere">{line.name}</p>
                <p className="text-[15px] font-medium text-bad">{hasCome(line) ? texts.restNotCome : texts.notCome}</p>
                <OrderedAmount line={line} />
              </div>
            </div>
            {onReturn && (
              <button type="button" onClick={() => onReturn(line.stockItemId)} aria-label={`${texts.returnLine}: ${line.name}`} className={cn(secondButton, 'shrink-0 px-4')}>
                <Undo2 aria-hidden className="size-5" />
                <span className="max-sm:sr-only">{texts.returnShort}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** «Принять» was pressed beside an order, but the form is about something else. */
export function PostponedOrder({ order, onBegin }: { readonly order: Order; readonly onBegin: () => void }) {
  return (
    <InfoCard Icon={FilePen}>
      <p>{describePostponedOrder(order.supplier.name)}</p>
      <div className="mt-3">
        <button type="button" onClick={onBegin} className={cn(secondButton, 'max-sm:px-4')}>
          {texts.begin}
        </button>
      </div>
    </InfoCard>
  );
}

/** The link was right once, or somebody has mistyped it. */
export function UnknownOrder() {
  return <InfoCard Icon={CircleHelp}>{texts.unknownOrder}</InfoCard>;
}

interface AlreadyReceivedProps {
  readonly receipts: Order['receipts'];
  readonly now: Date;
}

/** Somebody has recorded a receipt of the chosen order while this one was being written. */
export function AlreadyReceived({ receipts, now }: AlreadyReceivedProps) {
  return (
    <Notice Icon={PackageCheck} heading={texts.alreadyReceived}>
      <ul>
        {receipts.map(({ documentId, happenedAt, userName }) => (
          <li key={documentId} className="font-medium wrap-anywhere">
            {userName}, {describeMoment(happenedAt, now)}
          </li>
        ))}
      </ul>
      <p>{texts.maybeTheSame}</p>
    </Notice>
  );
}
