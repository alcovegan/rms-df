import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { JOURNAL_ADDRESS } from '@/addresses.ts';
import { ChoiceField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { fieldGrids } from '@/forms/field-grid.ts';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { describeOrder, findOfferedOrders } from '@/purchases/order-choices.ts';
import { orderChoiceTexts } from '@/purchases/texts.ts';
import { useOpens } from '@/use-opens.ts';

import { findArrivalMistakes, findRecent, findSides, itemsInLines } from './arrival.ts';
import { ArrivalFields } from './ArrivalFields.tsx';
import { type CountedItems, serverTime } from './ask-counted-items.ts';
import { type Choices, mayUse } from './ask-stock.ts';
import type { DocumentForm, FormState } from './document-form.ts';
import { DocumentLine } from './DocumentLine.tsx';
import {
  type DocumentKind,
  findForeignWarehouse,
  findMistakes,
  findOfferedItems,
  hasContent,
  isWarehouseGone,
  MOST_LINES,
  sumOfDocument,
  toExactNumber,
} from './entered-document.ts';
import { findNewReceipts, findNotCome, findOrderLine } from './order-lines.ts';
import { AlreadyReceived, NotCome, OrderHint, PostponedOrder, type ReceivableOrders, UnknownOrder } from './OrderOfReceipt.tsx';
import { ForeignDraft } from './ForeignDraft.tsx';
import { arrivalTexts, choiceMistakes, describeTooLong, documentTexts, formTexts, refusalTexts, whichIsOpenedTexts } from './texts.ts';
import { useChosenWarehouse } from './use-chosen-warehouse.ts';
import { SEEING_ORDERS } from './warehouse-uses.ts';

interface DocumentFieldsProps {
  readonly kind: DocumentKind;
  readonly form: DocumentForm;
  readonly formState: FormState;
  readonly choices: Choices;
  /** Only for a receipt. */
  readonly receivable?: ReceivableOrders | undefined;
  readonly isOrderUnknown?: boolean;
  /** When the items were counted last. Undefined if nobody has told it. */
  readonly counted?: CountedItems | undefined;
}

/** An order has an id of another kind, so this one is nobody's. */
const WITHOUT_ORDER = 'none';

export function DocumentFields({ kind, form, formState: { entered, phase }, choices, receivable: allOrders, isOrderUnknown = false, counted }: DocumentFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const [chosenWarehouseId, rememberChoice] = useChosenWarehouse();

  const texts = documentTexts[kind];
  const mistakes = findMistakes(kind, entered, choices);
  const foreignWarehouse = findForeignWarehouse(entered, choices.warehouses, chosenWarehouseId);
  const stockItems = findOfferedItems(kind, choices.stockItems);

  const isEditing = phase.name === 'editing';
  // New with every change of the form: this very minute must not become the future because the last answer is half a minute old.
  const serverNow = counted && serverTime(counted);
  /** The clock of the server had the last word, and it stays until something is changed. */
  const arrivalNow = isEditing && phase.aheadOf !== undefined ? new Date(phase.aheadOf) : serverNow;
  // Nobody can follow a hint while the form is closed.
  const countedItems = phase.name === 'unknown' || !counted ? [] : counted.items;
  // One that is gone from the list has no name, and its line says so.
  const itemIds = itemsInLines(entered).filter((id) => stockItems.some((item) => item.id === id));
  const recent = serverNow ? findRecent(itemIds, countedItems, serverNow) : {};
  const arrivalMistakes = findArrivalMistakes(entered, countedItems, arrivalNow);
  const isOpenedToldBelow = entered.isEarlier ? arrivalMistakes.openedLater.length > 0 : recent.opened !== undefined;
  const orderId = entered.purchaseOrderId ?? '';
  const warehouse = choices.warehouses.find(({ id }) => id === entered.warehouseId);
  // Where the person sees no orders, they are not asked for one.
  const receivable = orderId !== '' || !warehouse || mayUse(warehouse, SEEING_ORDERS) ? allOrders : undefined;
  const order = receivable?.orders.find(({ id }) => id === orderId);
  const offered = receivable ? findOfferedOrders(receivable.orders, entered.warehouseId, orderId) : [];
  const notCome = order ? findNotCome(order, entered.lines) : [];
  const newReceipts = order && isEditing ? findNewReceipts(order, entered) : [];
  const isTooLong = entered.lines.length > MOST_LINES;
  const alreadyReceived = useRef<HTMLDivElement>(null);
  /** How many of them the person was led to. The next press after that is meant. */
  const [toldReceipts, setToldReceipts] = useState(0);
  const [returnedLines, setReturnedLines] = useState(0);
  useEffect(() => {
    // The returned line is the last one, and its quantity comes first in it.
    if (returnedLines > 0) fields.current?.querySelector<HTMLElement>(':scope > fieldset:last-of-type input')?.focus();
  }, [returnedLines, fields]);
  const postponedOrder = isEditing ? form.getPostponedOrder() : undefined;

  const isWrong = (now: Date | undefined): boolean => {
    const { moment, openedLater } = findArrivalMistakes(entered, countedItems, now);
    return mistakes.count > 0 || moment !== undefined || openedLater.length > 0;
  };
  const sendOrShow = async (): Promise<void> => {
    await form.send();
    const { phase: next } = form.getState();
    if (next.name === 'editing' && next.aheadOf !== undefined) showMistakes();
  };
  const send = (): void => {
    // What was ahead when the server was asked last may have come since.
    if (phase.name !== 'unknown' && isWrong(counted && serverTime(counted))) {
      showMistakes();
      return;
    }
    if (phase.name !== 'unknown' && isTooLong) return;
    if (newReceipts.length > toldReceipts) {
      setToldReceipts(newReceipts.length);
      alreadyReceived.current?.focus({ preventScroll: true });
      alreadyReceived.current?.scrollIntoView({ block: 'center' });
      return;
    }
    forget();
    void sendOrShow();
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const chooseWarehouse = (warehouseId: string): void => {
    rememberChoice(warehouseId);
    form.choose({ warehouseId });
  };

  const returnLine = (stockItemId: string): void => {
    form.returnLine(stockItemId);
    setReturnedLines(returnedLines + 1);
  };
  const beginPostponed = (): void => {
    if (postponedOrder) rememberChoice(postponedOrder.warehouse.id);
    forget();
    form.beginPostponedOrder();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={texts} refusals={refusalTexts} onClear={clear} isPlaceClosed={entered.lines.some(hasContent) && isWarehouseGone(entered.warehouseId, choices.warehouses)}>
        {isEditing && phase.refusal === 'before_first_stocktake' && <WhichIsOpened isToldBelow={isOpenedToldBelow} />}
      </PhaseNotice>
      {foreignWarehouse && phase.name !== 'unknown' && <ForeignDraft warehouse={foreignWarehouse} />}
      {isOrderUnknown && isEditing && orderId === '' && <UnknownOrder />}
      {newReceipts.length > 0 && receivable && (
        <div ref={alreadyReceived} tabIndex={-1} className="outline-none">
          <AlreadyReceived receipts={newReceipts} now={receivable.now} />
        </div>
      )}
      {postponedOrder && <PostponedOrder order={postponedOrder} onBegin={beginPostponed} />}
      {/* While the fate of the document is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className={cn('grid gap-4 p-4 shadow-card ring-0 sm:p-5', receivable ? fieldGrids.two : fieldGrids.one)}>
          <ChoiceField
            label={formTexts.warehouse}
            value={entered.warehouseId}
            choices={choices.warehouses}
            placeholder={formTexts.chooseWarehouse}
            goneText={formTexts.goneFromList}
            mistake={isChecked && mistakes.isWarehouseMissing ? choiceMistakes.warehouse : undefined}
            onValue={chooseWarehouse}
          />
          {receivable && (
            <>
              <ChoiceField
                label={orderChoiceTexts.order}
                value={orderId || WITHOUT_ORDER}
                choices={[{ id: WITHOUT_ORDER, name: orderChoiceTexts.withoutOrder }, ...offered.map((one) => ({ id: one.id, name: describeOrder(one, receivable.now) }))]}
                goneText={orderChoiceTexts.goneOrder}
                onValue={(id) => {
                  setToldReceipts(0);
                  form.chooseOrder(offered.find((one) => one.id === id));
                }}
              />
              {isEditing && <OrderHint order={order} now={receivable.now} isOrderOffered={offered.length > 0} />}
            </>
          )}
          {kind === 'goods_receipt' && (
            <ArrivalFields
              entered={entered}
              itemIds={itemIds}
              stockItems={choices.stockItems}
              hasOrder={orderId !== ''}
              recent={recent}
              sides={arrivalNow ? findSides(entered, countedItems, arrivalNow) : {}}
              now={arrivalNow}
              mistakes={arrivalMistakes}
              isChecked={isChecked}
              onChange={form.choose}
            />
          )}
        </Card>
        {entered.lines.map((line, index) => (
          <DocumentLine
            key={line.key}
            kind={kind}
            number={index + 1}
            line={line}
            stockItems={stockItems}
            ordered={findOrderLine(order, line.stockItemId)}
            isNotOrdered={order !== undefined && line.stockItemId !== '' && !findOrderLine(order, line.stockItemId)}
            mistakes={mistakes.lines[index] ?? {}}
            isChecked={isChecked}
            onChange={(change) => form.changeLine(line.key, change)}
            onRemove={entered.lines.length > 1 ? () => form.removeLine(line.key) : undefined}
          />
        ))}
        {notCome.length > 0 && <NotCome lines={notCome} onReturn={isEditing ? returnLine : undefined} />}
        {isEditing &&
          (entered.lines.length < MOST_LINES ? (
            <button type="button" onClick={form.addLine} className={secondButton}>
              <Plus aria-hidden className="size-5" />
              {formTexts.addLine}
            </button>
          ) : (
            !isTooLong && <p className="px-2 text-[15px] text-muted-foreground">{formTexts.mostLines}</p>
          ))}
      </fieldset>
      <ActionBar
        summary={<Sum amount={formatMoney(toExactNumber(sumOfDocument(kind, entered.lines)))} />}
        warning={isTooLong && isEditing ? describeTooLong(entered.lines.length) : isChecked && isWrong(arrivalNow) ? formTexts.mistakes : undefined}
        note={!entered.isEarlier && entered.lines.length > 1 && (recent.counted ?? recent.opened) ? arrivalTexts.lookAtHint : undefined}
      >
        <MainButton phase={phase} name={texts.send} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

/** After the refusal: which item it is about. Whoever has no journal is told at least what the page knows. */
function WhichIsOpened({ isToldBelow }: { readonly isToldBelow: boolean }) {
  const isInJournal = useOpens()(JOURNAL_ADDRESS);
  if (isToldBelow) return <p>{whichIsOpenedTexts.below}</p>;
  return isInJournal && <p>{whichIsOpenedTexts.journal}</p>;
}

function Sum({ amount }: { readonly amount: string }) {
  return (
    <p className="flex min-w-24 flex-col px-1 md:mr-auto">
      <span className="text-sm text-muted-foreground">{formTexts.sum}</span>
      <span className="num text-lg leading-tight font-medium">{amount}</span>
    </p>
  );
}
