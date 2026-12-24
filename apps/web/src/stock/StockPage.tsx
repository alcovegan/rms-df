import { PackageOpen } from 'lucide-react';
import { useCallback, useState } from 'react';

import { OPENING_ADDRESS, RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';

import { askStock, chooseWarehouse, type StockReport, type StockRow } from './ask-stock.ts';
import { ChoiceField } from './fields.tsx';
import { formatAveragePrice, formatQuantity } from './format.ts';
import { NoGroup } from './NoGroup.tsx';
import { readRememberedWarehouse, rememberWarehouse } from './remembered-warehouse.ts';
import { emptyStockText, stockTexts } from './texts.ts';

const memory: Memory<StockReport> = { data: undefined };

export function StockPage() {
  const [wantedId, setWantedId] = useState(readRememberedWarehouse);
  const ask = useCallback(() => askStock(fetch, wantedId), [wantedId]);
  const { state, data: report } = useQuestion(memory, ask);

  const warehouse = report && chooseWarehouse(report.warehouses, wantedId);
  // Until the answer about another warehouse comes, the items on hand are not the ones of the chosen warehouse.
  const items = warehouse && report.warehouseId === warehouse.id ? report.items : undefined;
  const isGroupMissing = report && (!warehouse || (items && !report.isGroupComplete));
  const isDown = state === 'server-down' || state === 'database-down';

  const choose = (id: string): void => {
    rememberWarehouse(id);
    setWantedId(id);
  };

  return (
    <main className="flex flex-1 flex-col gap-3 pb-12 sm:gap-4">
      <h1 className="px-2 pt-2 pb-1 text-3xl font-medium tracking-tight">{stockTexts.heading}</h1>
      <div aria-live="polite" className="empty:hidden">
        {isDown && (
          <ConnectionNotice state={state}>{items && items.length > 0 && stockTexts.olderData}</ConnectionNotice>
        )}
      </div>
      {isGroupMissing && !isDown && <NoGroup />}
      {warehouse && !isGroupMissing && (
        <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
          <ChoiceField label={stockTexts.warehouse} value={warehouse.id} choices={report.warehouses} onValue={choose} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <AppLink href={RECEIPT_ADDRESS} className={mainButton} onClickCapture={() => rememberWarehouse(warehouse.id)}>
              {stockTexts.receive}
            </AppLink>
            <AppLink href={OPENING_ADDRESS} className={secondButton} onClickCapture={() => rememberWarehouse(warehouse.id)}>
              {stockTexts.open}
            </AppLink>
          </div>
        </Card>
      )}
      {items && items.length > 0 && <StockList items={items} />}
      {items?.length === 0 && !isGroupMissing && !isDown && (
        <EmptyCard Icon={PackageOpen} heading={emptyStockText.heading}>
          {emptyStockText.explanation}
        </EmptyCard>
      )}
      {!isDown && (!report || (warehouse && !items)) && <LoadingCard text={stockTexts.loading} />}
    </main>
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

/** The quantity is what a person looks for, the money stands below it. */
function StockLine({ item: { name, unit, quantity, cost, averagePrice } }: { readonly item: StockRow }) {
  return (
    <li className="grid gap-y-1 rounded-2xl px-3 py-3 sm:hover:bg-muted">
      <div className="flex items-baseline justify-between gap-4">
        <p className="min-w-0 text-base leading-snug font-medium wrap-anywhere">{name}</p>
        <p className="num shrink-0 text-right text-[17px] font-medium">{formatQuantity(quantity, unit)}</p>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px] text-muted-foreground">
        <p className="num">{averagePrice !== null && formatAveragePrice(averagePrice, unit)}</p>
        <p className="num ml-auto text-right">{formatMoney(cost)}</p>
      </div>
    </li>
  );
}
