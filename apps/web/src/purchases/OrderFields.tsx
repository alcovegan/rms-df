import { HandCoins, Plus } from 'lucide-react';
import { useEffect } from 'react';

import { AGREED_PRICE_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { ChoiceField, NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { RemoveButton } from '@/components/RemoveButton.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { quantityMistakes } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { secondButton } from '@/lib/button-look.ts';
import type { ExactNumber } from '@/lib/exact-number.ts';
import { formatMoney } from '@/lib/format.ts';
import type { QuestionView } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { findOtherWarehouse, isWarehouseGone, MOST_LINES, toExactNumber } from '@/stock/entered-document.ts';
import { ForeignDraft } from '@/stock/ForeignDraft.tsx';
import { formatPrice } from '@/stock/format.ts';
import { unitNames } from '@/stock/units.ts';
import { useChosenWarehouse } from '@/stock/use-chosen-warehouse.ts';
import { useOpening } from '@/use-opens.ts';
import { whoDoesForGroup } from '@/who-does-it.ts';

import { type AgreedPrice, findPricesInForce, type SuppliersReport } from './ask-suppliers.ts';
import { costOfOrderLine, type EnteredOrderLine, findOrderMistakes, findPriceOf, hasOrderContent, type OrderLineMistakes, sumOfOrder } from './entered-order.ts';
import type { OrderForm, OrderFormState } from './order-form.ts';
import { arePricesOutdated, findEarlierPrice } from './refused-prices.ts';
import { orderFate, orderFormTexts as texts, orderMistakes, orderRefusals } from './texts.ts';

interface OrderFieldsProps {
  readonly form: OrderForm;
  readonly formState: OrderFormState;
  readonly choices: Choices;
  readonly report: SuppliersReport;
  readonly pricesState: QuestionView<unknown>['state'];
}

export function OrderFields({ form, formState: { entered, phase }, choices, report, pricesState }: OrderFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const [chosenWarehouseId, rememberChoice] = useChosenWarehouse();

  const { supplierId, warehouseId, lines } = entered;
  const isUnknown = phase.name === 'unknown';
  const whoAgrees = whoDoesForGroup('agreedPrice', useOpening()(AGREED_PRICE_ADDRESS));
  const refusedPrices = form.getRefusedPrices();
  /** The server knows a newer price than the page. What is here must not be taken for the new one, nor sent again. */
  const isWaiting = refusedPrices?.supplierId === supplierId && arePricesOutdated(report, refusedPrices);
  const prices = findPricesInForce(report, supplierId);
  const isSupplierKnown = report.suppliers.some(({ id }) => id === supplierId);
  const hasNoPrices = isSupplierKnown && prices.length === 0;
  /** A price may be gone while somebody writes: what they have written stays in sight. */
  const isFormShown = !hasNoPrices || isUnknown || lines.some(({ seenPrice }) => seenPrice !== undefined);
  const mistakes = findOrderMistakes(entered, choices, report.suppliers, prices);
  const foreignWarehouse = hasOrderContent(entered) ? findOtherWarehouse(warehouseId, choices.warehouses, chosenWarehouseId) : undefined;

  useEffect(() => {
    if (refusedPrices?.supplierId === supplierId && !isWaiting) form.takeNewPrices(prices);
  });

  const send = (): void => {
    if (isWaiting && !isUnknown) return;
    if (!isUnknown && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send({ prices });
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const chooseWarehouse = (id: string): void => {
    rememberChoice(id);
    form.choose({ warehouseId: id });
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={orderFate} refusals={orderRefusals} onClear={clear} isPlaceClosed={hasOrderContent(entered) && isWarehouseGone(warehouseId, choices.warehouses)} />
      {foreignWarehouse && !isUnknown && <ForeignDraft warehouse={foreignWarehouse} />}
      {isWaiting && !isUnknown && (
        <div aria-live="polite">
          {pricesState === 'server-down' || pricesState === 'database-down' ? <ConnectionNotice state={pricesState} /> : <LoadingCard text={texts.loadingPrices} />}
        </div>
      )}
      {/* While the fate of the order is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <ChoiceField
            label={texts.warehouse}
            value={warehouseId}
            choices={choices.warehouses}
            placeholder={texts.chooseWarehouse}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isWarehouseMissing ? orderMistakes.warehouse : undefined}
            onValue={chooseWarehouse}
          />
          <ChoiceField
            label={texts.supplier}
            value={supplierId}
            choices={report.suppliers}
            placeholder={texts.chooseSupplier}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isSupplierMissing ? orderMistakes.supplier : undefined}
            onValue={(id) => form.chooseSupplier(id, findPricesInForce(report, id))}
          />
          {isSupplierKnown && !hasNoPrices && phase.name === 'editing' && (
            <div className="px-1 text-[15px] leading-snug text-muted-foreground md:col-span-2">
              <p className="text-pretty">
                {texts.onlyAgreed} {whoAgrees}
              </p>
              <AppLink href={AGREED_PRICE_ADDRESS} className="flex min-h-11 items-center self-start font-medium text-foreground underline underline-offset-4">
                {texts.agree}
              </AppLink>
            </div>
          )}
        </Card>
        {isFormShown &&
          lines.map((line, index) => (
            <OrderLineFields
              key={line.key}
              number={index + 1}
              line={line}
              prices={prices}
              itemName={choices.stockItems.find(({ id }) => id === line.stockItemId)?.name}
              isSupplierChosen={isSupplierKnown}
              isWaiting={isWaiting}
              whoAgrees={whoAgrees}
              earlierPrice={findEarlierPrice(line, findPriceOf(prices, line.stockItemId))}
              mistakes={mistakes.lines[index] ?? {}}
              isChecked={isChecked}
              onItem={(agreed) => form.chooseItem(line.key, agreed)}
              onQuantity={(quantity) => form.changeLine(line.key, { quantity })}
              onRemove={lines.length > 1 ? () => form.removeLine(line.key) : undefined}
            />
          ))}
        {phase.name === 'editing' &&
          !hasNoPrices &&
          (lines.length < MOST_LINES ? (
            <button type="button" onClick={form.addLine} className={secondButton}>
              <Plus aria-hidden className="size-5" />
              {texts.addLine}
            </button>
          ) : (
            <p className="px-2 text-[15px] text-muted-foreground">{texts.mostLines}</p>
          ))}
      </fieldset>
      {hasNoPrices && phase.name === 'editing' && (
        <InfoCard Icon={HandCoins}>
          <p>
            {texts.noPrices} {whoAgrees ?? texts.agreeFirst}
          </p>
          <div className="mt-3 empty:hidden">
            <AppLink href={AGREED_PRICE_ADDRESS} className={cn(secondButton, 'max-sm:px-4')}>
              {texts.agree}
            </AppLink>
          </div>
        </InfoCard>
      )}
      {isFormShown && (
        <ActionBar
          summary={
            <p className="flex min-w-24 flex-col px-1 md:mr-auto">
              <span className="text-sm text-muted-foreground">{texts.sum}</span>
              <span className="num text-lg leading-tight font-medium">{formatMoney(toExactNumber(sumOfOrder(lines, prices)))}</span>
            </p>
          }
          warning={isWaiting && phase.name === 'editing' ? texts.waitForPrices : isChecked && mistakes.count > 0 ? texts.mistakes : undefined}
        >
          <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
        </ActionBar>
      )}
    </>
  );
}

interface OrderLineFieldsProps {
  /** From one on. */
  readonly number: number;
  readonly line: EnteredOrderLine;
  /** What can be ordered from the chosen supplier today. */
  readonly prices: readonly AgreedPrice[];
  /** Of the chosen item, also if it cannot be ordered any more. */
  readonly itemName: string | undefined;
  readonly isSupplierChosen: boolean;
  /** The prices that are here are not the right ones any more. */
  readonly isWaiting: boolean;
  /** Who records an agreed price, if the person cannot. */
  readonly whoAgrees: string | undefined;
  /** What stood here before the price has changed. */
  readonly earlierPrice: ExactNumber | undefined;
  readonly mistakes: OrderLineMistakes;
  readonly isChecked: boolean;
  readonly onItem: (agreed: AgreedPrice) => void;
  readonly onQuantity: (quantity: string) => void;
  /** Undefined for the only line. */
  readonly onRemove: (() => void) | undefined;
}

function OrderLineFields({ number, line, prices, itemName, isSupplierChosen, isWaiting, whoAgrees, earlierPrice, mistakes, isChecked, onItem, onQuantity, onRemove }: OrderLineFieldsProps) {
  const { isLeft, leave } = useLeftFields<'quantity'>();
  const agreed = findPriceOf(prices, line.stockItemId);
  const cost = isWaiting ? undefined : costOfOrderLine(line, prices);
  const isQuantityTold = isChecked || (isLeft('quantity') && line.quantity.trim() !== '');
  const isItemTold = isChecked || mistakes.stockItemId === 'repeated';
  const isPriceGone = isSupplierChosen && line.stockItemId !== '' && !agreed && !isWaiting;

  return (
    <fieldset aria-label={`${texts.line} ${number}`} className="min-w-0">
      {/* On a wide screen a line of the order is one line. */}
      <Card className="grid grid-cols-1 gap-3 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_11rem]">
        <ChoiceField
          label={texts.item}
          value={line.stockItemId}
          choices={prices.map(({ stockItemId, name }) => ({ id: stockItemId, name }))}
          placeholder={isSupplierChosen ? texts.chooseItem : texts.chooseSupplierFirst}
          goneText={itemName ?? texts.goneItem}
          mistake={mistakes.stockItemId && isItemTold ? orderMistakes[mistakes.stockItemId] : undefined}
          onValue={(stockItemId) => {
            const chosen = findPriceOf(prices, stockItemId);
            if (chosen) onItem(chosen);
          }}
        />
        {isPriceGone && (
          <p className="px-1 text-[15px] text-pretty text-bad wrap-anywhere max-md:-mt-1.5 md:order-last md:col-span-3">
            {itemName ?? texts.item}: {texts.priceGone} {whoAgrees === undefined ? texts.agreeOrChoose : `${texts.chooseAnother} ${whoAgrees}`}
          </p>
        )}
        {/* On a phone right below the item, on a wide screen below the whole line. */}
        {agreed && !isWaiting && (
          <p className="px-1 text-[15px] text-muted-foreground tabular-nums max-md:-mt-1.5 md:order-last md:col-span-3">
            {texts.price}&nbsp;<span className="num">{formatPrice(agreed.price, agreed.unit)}</span>
            {earlierPrice !== undefined && (
              <span className="font-medium text-bad">
                , {texts.earlierPrice}&nbsp;<span className="num">{formatPrice(earlierPrice, agreed.unit)}</span>
              </span>
            )}
          </p>
        )}
        <NumberField
          label={agreed ? `${texts.quantity}, ${unitNames[agreed.unit]}` : texts.quantity}
          value={line.quantity}
          mistake={mistakes.quantity && isQuantityTold ? quantityMistakes[mistakes.quantity] : undefined}
          onValue={onQuantity}
          onLeave={leave('quantity')}
        />
        {/* Beside the fields and not beside their labels. */}
        <div className={cn('flex min-h-11 items-center justify-between gap-2 pl-1 md:mt-6.5 md:h-13 md:justify-end', !onRemove && !cost && 'max-md:hidden')}>
          <p className="num min-w-0 text-base font-medium">{cost && formatMoney(toExactNumber(cost))}</p>
          {onRemove && <RemoveButton name={`${texts.removeLine} ${number}`} onRemove={onRemove} />}
        </div>
      </Card>
    </fieldset>
  );
}
