import { PackageMinus, PackageOpen } from 'lucide-react';
import { useCallback, useEffect } from 'react';

import { COOKING_ADDRESS, COUNT_ADDRESS, OPENING_ADDRESS, PURCHASES_ADDRESS, RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { ChoiceField } from '@/components/fields.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Notice } from '@/components/Notice.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import { requestUntil } from '@/lib/request-until.ts';
import { createMemory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { useOpens } from '@/use-opens.ts';

import { askStock, chooseWarehouse, type StockReport, type StockRow } from './ask-stock.ts';
import { formatAveragePrice, formatQuantity, isBelowZero } from './format.ts';
import { NoGroup } from './NoGroup.tsx';
import { rememberWarehouse } from './remembered-warehouse.ts';
import { belowZeroHeading, describeBelowZero, describeEmptyStock, emptyStockHeading, stockTexts } from './texts.ts';
import { useShownWarehouse } from './use-shown-warehouse.ts';

/** What is done with the warehouse that is shown. Only «Закупки» are about no certain one. */
const ACTIONS = [
  { address: RECEIPT_ADDRESS, name: stockTexts.receive, look: mainButton, isHere: true },
  { address: COOKING_ADDRESS, name: stockTexts.cook, look: secondButton, isHere: true },
  { address: COUNT_ADDRESS, name: stockTexts.count, look: secondButton, isHere: true },
  { address: PURCHASES_ADDRESS, name: stockTexts.purchases, look: secondButton, isHere: false },
  { address: OPENING_ADDRESS, name: stockTexts.open, look: secondButton, isHere: true },
] as const;

const memory = createMemory<StockReport>();

export function StockPage() {
  const { inAddress, chosenId, choose } = useShownWarehouse();
  const ask = useCallback((signal: AbortSignal) => askStock(requestUntil(signal), inAddress, chosenId), [inAddress, chosenId]);
  const { state, data: report } = useQuestion(memory, ask);

  const warehouse = report && chooseWarehouse(report.warehouses, inAddress, chosenId);
  const shownId = warehouse?.id;
  useEffect(() => {
    // Who came here by a link looks at it as well, so the forms begin with it. An unknown one is not remembered.
    if (inAddress !== undefined && shownId === inAddress) rememberWarehouse(inAddress);
  }, [inAddress, shownId]);
  // Until the answer about another warehouse comes, the items on hand are not the ones of the chosen warehouse.
  const items = warehouse && report.warehouseId === warehouse.id ? report.items : undefined;
  const isGroupMissing = report && (!warehouse || (items && !report.isGroupComplete));
  const isDown = state === 'server-down' || state === 'database-down';
  const where = warehouse?.venueId;
  const opens = useOpens();
  const rights = { mayReceive: opens(RECEIPT_ADDRESS, where), mayKeep: opens(COUNT_ADDRESS, where) };

  return (
    <>
      <PageHeading>{stockTexts.heading}</PageHeading>
      <div aria-live="polite" className="empty:hidden">
        {isDown && (
          <ConnectionNotice state={state}>{items && items.length > 0 && stockTexts.olderData}</ConnectionNotice>
        )}
      </div>
      {isGroupMissing && !isDown && <NoGroup />}
      {warehouse && !isGroupMissing && (
        <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
          {/* A field with one short name in it: across the whole card its arrow would stand far away from the name. */}
          <div className="lg:max-w-xl">
            <ChoiceField label={stockTexts.warehouse} value={warehouse.id} choices={report.warehouses} onValue={choose} />
          </div>
          <div className="flex flex-col gap-2 empty:hidden sm:flex-row sm:flex-wrap">
            {ACTIONS.map(({ address, name, look, isHere }) => (
              <AppLink key={address} href={address} where={isHere ? where : undefined} className={look} onClickCapture={() => rememberWarehouse(warehouse.id)}>
                {name}
              </AppLink>
            ))}
          </div>
        </Card>
      )}
      {items?.some(({ quantity }) => isBelowZero(quantity)) && (
        <Notice Icon={PackageMinus} heading={belowZeroHeading}>
          {describeBelowZero(rights)}
        </Notice>
      )}
      {items && items.length > 0 && <StockList items={items} />}
      {items?.length === 0 && !isGroupMissing && !isDown && (
        <EmptyCard Icon={PackageOpen} heading={emptyStockHeading}>
          {describeEmptyStock(rights)}
        </EmptyCard>
      )}
      {!isDown && (!report || (warehouse && !items)) && <LoadingCard text={stockTexts.loading} />}
    </>
  );
}

function StockList({ items }: { readonly items: readonly StockRow[] }) {
  return (
    <Card className="gap-0 px-2 py-2 shadow-card ring-0 sm:px-3 sm:py-3">
      <ul>
        {items.map((item) => (
          <StockLine key={item.stockItemId} item={item} />
        ))}
      </ul>
    </Card>
  );
}

/** The quantity is what a person looks for. The money stands below it, on a wide screen beside it. */
function StockLine({ item: { name, unit, kind, quantity, cost, averagePrice } }: { readonly item: StockRow }) {
  const isLacking = isBelowZero(quantity);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 rounded-2xl px-3 py-3 sm:hover:bg-muted md:grid-cols-[minmax(0,1fr)_9rem_11rem_10rem]">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-base leading-snug font-medium wrap-anywhere">
        <span className="min-w-0">{name}</span>
        {kind === 'preparation' && (
          <span className="inline-flex min-h-6 items-center rounded-full bg-good-soft px-2.5 text-[13px] font-medium whitespace-nowrap text-good">
            {stockTexts.preparation}
          </span>
        )}
        {isLacking && (
          <span className="inline-flex min-h-6 items-center rounded-full bg-bad-soft px-2.5 text-[13px] font-medium whitespace-nowrap text-bad">
            {stockTexts.belowZero}
          </span>
        )}
      </p>
      <p className={cn('num text-right text-[17px] font-medium', isLacking && 'text-bad')}>{formatQuantity(quantity, unit)}</p>
      <p className="num text-[15px] text-muted-foreground md:text-right">{averagePrice !== null && formatAveragePrice(averagePrice, unit)}</p>
      <p className="num text-right text-[15px] text-muted-foreground">{formatMoney(cost)}</p>
    </li>
  );
}
