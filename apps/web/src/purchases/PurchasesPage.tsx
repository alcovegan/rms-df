import { ClipboardList } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { AGREED_PRICE_ADDRESS, NEW_ORDER_ADDRESS, RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoment } from '@/lib/format.ts';
import { createMemory, PAUSE_MS, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { useRights } from '@/session/person-context.ts';
import { formatPrice, formatQuantity } from '@/stock/format.ts';
import { RECEIVING } from '@/stock/warehouse-uses.ts';
import { useOpening } from '@/use-opens.ts';
import { whoDoesForGroup } from '@/who-does-it.ts';

import { askOffAgreement, askOrders, type OffAgreementReceipt, type OffAgreementReport, type Order, type OrdersReport, pauseOfOrders } from './ask-orders.ts';
import { askSuppliers, suppliersMemory, type SuppliersReport } from './ask-suppliers.ts';
import { NoSuppliers } from './NoSuppliers.tsx';
import { OrderCard } from './OrderCard.tsx';
import { describeNothingOrdered, nothingOrderedHeading, purchasesTexts as texts } from './texts.ts';

const ordersMemory = createMemory<OrdersReport>();
const offAgreementMemory = createMemory<OffAgreementReport>();
const askForOrders = () => askOrders(fetch);
const askForOffAgreement = () => askOffAgreement(fetch);
const askForSuppliers = () => askSuppliers(fetch);

/** The page only wants to know whether there are any suppliers, and that hardly changes. */
const SUPPLIERS_PAUSE_MS = 30_000;
const pauseOfSuppliers = ({ suppliers }: SuppliersReport) => (suppliers.length > 0 ? SUPPLIERS_PAUSE_MS : PAUSE_MS);

/** Hundreds of cards at once make a phone slow. The newest ones come first. */
const SHOWN_AT_ONCE = 20;

/*
 * The cards stand right in `main`, without a box around those of one part: a part is what stands between two headings.
 */
export function PurchasesPage() {
  const { may, mayBeside } = useRights();
  const openingOf = useOpening();
  const [seesOrders, seesReceipts, seesPrices] = [may('purchase_orders'), may('goods_receipts'), may('suppliers')];
  const orders = useQuestion(ordersMemory, seesOrders ? askForOrders : undefined, pauseOfOrders);
  const offAgreement = useQuestion(offAgreementMemory, seesReceipts ? askForOffAgreement : undefined);
  const suppliers = useQuestion(suppliersMemory, seesPrices ? askForSuppliers : undefined, pauseOfSuppliers);
  // Whoever receives goods where they do not see the stock has no other way there.
  const isReceiver = may(RECEIVING.section, RECEIVING.level) && (!may('stock') || mayBeside(RECEIVING, 'stock'));
  // All answers come from the same server, so one trouble is told once.
  const down = [orders.state, offAgreement.state, suppliers.state].find((state) => state === 'server-down' || state === 'database-down');
  // A part that is closed to the person is neither waited for nor missed.
  const isLoaded = (!seesOrders || orders.data !== undefined) && (!seesReceipts || offAgreement.data !== undefined) && (!seesPrices || suppliers.data !== undefined);
  const all = orders.data?.orders ?? [];
  const receipts = offAgreement.data?.receipts ?? [];
  const waiting = all.filter(({ state }) => state === 'waiting');
  const received = all.filter(({ state }) => state === 'received');
  const hasSuppliers = !seesPrices || (suppliers.data !== undefined && suppliers.data.suppliers.length > 0);

  return (
    <>
      <PageHeading explanation={isLoaded && hasSuppliers && (seesOrders ? texts.explanation : isReceiver && texts.receiverExplanation)}>{texts.heading}</PageHeading>
      <div aria-live="polite" className="empty:hidden">
        {(down === 'server-down' || down === 'database-down') && <ConnectionNotice state={down}>{isLoaded && texts.olderData}</ConnectionNotice>}
      </div>
      {!isLoaded && !down && <LoadingCard text={texts.loading} />}
      {isLoaded && !hasSuppliers && !down && <NoSuppliers />}
      {isLoaded && hasSuppliers && (
        <div className="flex flex-col gap-2 empty:hidden sm:flex-row">
          {isReceiver && (
            <AppLink href={RECEIPT_ADDRESS} className={mainButton}>
              {texts.toReceipt}
            </AppLink>
          )}
          <AppLink href={NEW_ORDER_ADDRESS} className={mainButton}>
            {texts.order}
          </AppLink>
          <AppLink href={AGREED_PRICE_ADDRESS} className={secondButton}>
            {texts.agree}
          </AppLink>
        </div>
      )}
      {isLoaded && seesOrders && hasSuppliers && all.length === 0 && !down && (
        <EmptyCard Icon={ClipboardList} heading={nothingOrderedHeading}>
          {describeNothingOrdered(openingOf(NEW_ORDER_ADDRESS) === 'open', whoDoesForGroup('agreedPrice', openingOf(AGREED_PRICE_ADDRESS)))}
        </EmptyCard>
      )}
      {isLoaded && all.length > 0 && (
        <>
          <PartHeading>{texts.waiting}</PartHeading>
          {waiting.length === 0 && (
            <Card className="p-4 text-[15px] shadow-card ring-0 sm:p-5">
              <p>{texts.nothingWaits}</p>
            </Card>
          )}
          <Cards all={waiting} show={(order: Order) => <OrderCard key={order.id} order={order} now={orders.now} />} />
        </>
      )}
      {isLoaded && received.length > 0 && (
        <>
          <PartHeading>{texts.received}</PartHeading>
          <Cards all={received} show={(order: Order) => <OrderCard key={order.id} order={order} now={orders.now} />} />
        </>
      )}
      {isLoaded && receipts.length > 0 && (
        <>
          <PartHeading explanation={texts.offAgreementExplanation}>{texts.offAgreement}</PartHeading>
          <Cards all={receipts} show={(receipt: OffAgreementReceipt) => <ReceiptCard key={receipt.documentId} receipt={receipt} now={offAgreement.now} />} />
        </>
      )}
    </>
  );
}

function PartHeading({ children, explanation }: { readonly children: string; readonly explanation?: string }) {
  return (
    <div className="flex flex-col gap-1 px-2 pt-3">
      <h2 className="text-xl font-medium tracking-tight">{children}</h2>
      {explanation !== undefined && <p className="text-[15px] text-pretty text-muted-foreground">{explanation}</p>}
    </div>
  );
}

/** The first ones, and a button for more as long as there are some. */
function Cards<T>({ all, show }: { readonly all: readonly T[]; readonly show: (one: T) => ReactNode }) {
  const [count, setCount] = useState(SHOWN_AT_ONCE);
  return (
    <>
      {all.slice(0, count).map(show)}
      {all.length > count && (
        <button type="button" onClick={() => setCount(count + SHOWN_AT_ONCE)} className={cn(secondButton, 'sm:self-center')}>
          {texts.showMore} {Math.min(SHOWN_AT_ONCE, all.length - count)}
        </button>
      )}
    </>
  );
}

function ReceiptCard({ receipt: { happenedAt, userName, warehouseName, lines }, now }: { readonly receipt: OffAgreementReceipt; readonly now: Date }) {
  return (
    <article>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5 md:grid md:grid-cols-2 md:gap-x-10">
        <div className="min-w-0 text-[15px] text-muted-foreground">
          <h3 className="text-[17px] leading-snug font-medium tracking-tight text-foreground wrap-anywhere">{warehouseName}</h3>
          <p className="wrap-anywhere">
            {texts.receivedAt} <span className="num">{formatMoment(happenedAt, now)}</span>, {userName}
          </p>
        </div>
        <ul className="flex min-w-0 flex-col gap-2 border-t pt-3 md:border-t-0 md:pt-0">
          {lines.map(({ name, unit, quantity, price }, place) => (
            // The same item may come twice, and the lines of a receipt keep their order.
            <li key={place} className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
              <span className="min-w-0 wrap-anywhere">{name}</span>
              <span className="ml-auto flex flex-wrap justify-end gap-x-3">
                <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
                <span className="num text-muted-foreground">{formatPrice(price, unit)}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </article>
  );
}
