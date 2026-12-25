import { ArrowDown, ArrowUp, CircleCheck, type LucideIcon, Sigma, TrendingDown, TrendingUp } from 'lucide-react';

import { cn } from '@/lib/utils.ts';
import { formatPrice, formatQuantity } from '@/stock/format.ts';

import type { NotOrderedItem, Order, OrderLine } from './ask-orders.ts';
import { describeLine, describeNotOrdered, describeOrderSum, type Difference, type DifferenceKind, isAsAgreed } from './differences.ts';
import { purchasesTexts as texts } from './texts.ts';

/** The sentence says everything, so a sign and a colour only help to find it. */
const SIGNS: Readonly<Record<DifferenceKind, { readonly Icon: LucideIcon; readonly look: string }>> = {
  less: { Icon: ArrowDown, look: 'text-bad' },
  more: { Icon: ArrowUp, look: 'text-foreground' },
  dearer: { Icon: TrendingUp, look: 'text-bad' },
  cheaper: { Icon: TrendingDown, look: 'text-good' },
  sum: { Icon: Sigma, look: 'text-foreground' },
};

function DifferenceLine({ difference: { kind, text } }: { readonly difference: Difference }) {
  const { Icon, look } = SIGNS[kind];
  return (
    <li className={`flex gap-2 text-[15px] leading-snug font-medium ${look}`}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 tabular-nums">{text}</span>
    </li>
  );
}

function Agreed({ text }: { readonly text: string }) {
  return (
    <p className="flex gap-2 text-[15px] leading-snug font-medium text-good">
      <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{text}</span>
    </p>
  );
}

/** «Заказано 10 кг по 350 ₽/кг, привезли 9,5 кг по 360 ₽/кг». A second price is told by the differences. */
function Numbers({ line: { quantity, unit, agreedPrice, received, prices, quantityDifference } }: { readonly line: OrderLine }) {
  const [only, ...others] = prices;
  return (
    <p className="text-[15px] text-muted-foreground tabular-nums">
      {texts.ordered} {formatQuantity(quantity, unit)} {texts.at}&nbsp;<span className="num">{formatPrice(agreedPrice, unit)}</span>
      {quantityDifference !== null && only && (
        <>
          , {texts.came} {formatQuantity(received, unit)}
          {others.length === 0 && (
            <>
              {' '}
              {texts.at}&nbsp;<span className="num">{formatPrice(only.price, unit)}</span>
            </>
          )}
        </>
      )}
    </p>
  );
}

/** Items below each other: the name with the numbers, and on a wide screen the differences beside them, if there are any. */
const ITEM = 'grid gap-x-10 gap-y-1.5 border-t pt-3';
const BESIDE = 'md:grid-cols-2';

function OrderedItem({ line, isAllAgreed }: { readonly line: OrderLine; readonly isAllAgreed: boolean }) {
  const differences = describeLine(line);
  const isAsOrdered = line.quantityDifference !== null && differences.length === 0 && !isAllAgreed;
  return (
    <li className={cn(ITEM, (differences.length > 0 || isAsOrdered) && BESIDE)}>
      <div className="min-w-0">
        <p className="text-base leading-snug font-medium wrap-anywhere">{line.name}</p>
        <Numbers line={line} />
      </div>
      {differences.length > 0 && (
        <ul className="flex min-w-0 flex-col gap-1">
          {differences.map((difference) => (
            <DifferenceLine key={difference.text} difference={difference} />
          ))}
        </ul>
      )}
      {isAsOrdered && <Agreed text={texts.lineAsAgreed} />}
    </li>
  );
}

function OtherItem({ item }: { readonly item: NotOrderedItem }) {
  return (
    <li className={cn(ITEM, BESIDE)}>
      <p className="min-w-0 text-base leading-snug font-medium wrap-anywhere">{item.name}</p>
      <ul className="min-w-0">
        <DifferenceLine difference={describeNotOrdered(item)} />
      </ul>
    </li>
  );
}

/** What was ordered and, as soon as something has come, what is different: the same words wherever an order is shown. */
export function OrderDifferences({ order }: { readonly order: Order }) {
  const isAllAgreed = isAsAgreed(order);
  const sum = describeOrderSum(order);
  return (
    <>
      {isAllAgreed && <Agreed text={texts.asAgreed} />}
      <ul className="flex flex-col gap-3">
        {order.lines.map((line) => (
          <OrderedItem key={line.stockItemId} line={line} isAllAgreed={isAllAgreed} />
        ))}
        {order.notOrdered.map((item) => (
          <OtherItem key={item.stockItemId} item={item} />
        ))}
      </ul>
      {sum !== undefined && <p className="border-t pt-3 text-[15px] font-medium text-pretty tabular-nums">{sum}</p>}
    </>
  );
}
