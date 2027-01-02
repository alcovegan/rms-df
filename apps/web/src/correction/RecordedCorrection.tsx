import { JOURNAL_ADDRESS, PURCHASES_ADDRESS, STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { RecordedCard, RecordedItem, RecordedItems, RecordedValue } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { orderChoiceTexts } from '@/purchases/texts.ts';
import { formatAveragePrice } from '@/stock/format.ts';
import { useOpens } from '@/use-opens.ts';

import type { CorrectedRow } from './correction-form.ts';
import { correctionTexts as texts } from './texts.ts';

/** How far the new price has gone: the goods themselves and everything that was made of them. */
export function RecordedCorrection({ items }: { readonly items: readonly CorrectedRow[] | undefined }) {
  const opens = useOpens();
  return (
    <RecordedCard
      heading={texts.recorded}
      actions={
        <>
          <AppLink href={JOURNAL_ADDRESS} className={mainButton}>
            {texts.openJournal}
          </AppLink>
          {/* Without the stock of this warehouse there would be another one to look at. */}
          {items && (
            <AppLink href={STOCK_ADDRESS} className={secondButton}>
              {texts.openStock}
            </AppLink>
          )}
          {!opens(JOURNAL_ADDRESS) && (
            <AppLink href={PURCHASES_ADDRESS} className={mainButton}>
              {orderChoiceTexts.openPurchases}
            </AppLink>
          )}
        </>
      }
    >
      {items && <p className="text-[15px] text-pretty">{items.length > 0 ? texts.averages : texts.nothingFollows}</p>}
      <RecordedItems>
        {items?.map(({ stockItemId, name, unit, averagePriceBefore, averagePrice }) => {
          const show = (price: CorrectedRow['averagePrice']) => (price === null ? texts.noPrice : formatAveragePrice(price, unit));
          return (
            <RecordedItem key={stockItemId} name={name}>
              <RecordedValue name={texts.before} value={show(averagePriceBefore)} />
              <RecordedValue name={texts.after} value={show(averagePrice)} />
            </RecordedItem>
          );
        })}
      </RecordedItems>
    </RecordedCard>
  );
}
