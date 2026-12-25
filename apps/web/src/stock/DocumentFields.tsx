import { Plus } from 'lucide-react';

import { ChoiceField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import { describeOrder, findOfferedOrders } from '@/purchases/order-choices.ts';
import { orderChoiceTexts } from '@/purchases/texts.ts';

import type { Choices } from './ask-stock.ts';
import type { DocumentForm, FormState } from './document-form.ts';
import { DocumentLine } from './DocumentLine.tsx';
import {
  type DocumentKind,
  findForeignWarehouse,
  findMistakes,
  findOfferedItems,
  MOST_LINES,
  sumOfDocument,
  toExactNumber,
} from './entered-document.ts';
import { findNotCome, findOrderLine } from './order-lines.ts';
import { NotCome, OrderHint, PostponedOrder, type ReceivableOrders } from './OrderOfReceipt.tsx';
import { ForeignDraft } from './ForeignDraft.tsx';
import { describePeople } from './people.ts';
import { choiceMistakes, documentTexts, formTexts, refusalTexts } from './texts.ts';
import { useChosenWarehouse } from './use-chosen-warehouse.ts';

interface DocumentFieldsProps {
  readonly kind: DocumentKind;
  readonly form: DocumentForm;
  readonly formState: FormState;
  readonly choices: Choices;
  /** Only for a receipt. */
  readonly receivable?: ReceivableOrders | undefined;
}

/** An order has an id of another kind, so this one is nobody's. */
const WITHOUT_ORDER = 'none';

export function DocumentFields({ kind, form, formState: { entered, phase }, choices, receivable }: DocumentFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const [chosenWarehouseId, rememberChoice] = useChosenWarehouse();

  const texts = documentTexts[kind];
  const mistakes = findMistakes(kind, entered, choices);
  const foreignWarehouse = findForeignWarehouse(entered, choices.warehouses, chosenWarehouseId);
  const stockItems = findOfferedItems(kind, choices.stockItems);

  const isEditing = phase.name === 'editing';
  const orderId = entered.purchaseOrderId ?? '';
  const order = receivable?.orders.find(({ id }) => id === orderId);
  const offered = receivable ? findOfferedOrders(receivable.orders, entered.warehouseId, orderId) : [];
  const notCome = order ? findNotCome(order, entered.lines) : [];
  const postponedOrder = isEditing ? form.getPostponedOrder() : undefined;

  const send = (): void => {
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send();
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const chooseWarehouse = (warehouseId: string): void => {
    rememberChoice(warehouseId);
    form.choose({ warehouseId });
  };

  const beginPostponed = (): void => {
    if (postponedOrder) rememberChoice(postponedOrder.warehouse.id);
    forget();
    form.beginPostponedOrder();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={texts} refusals={refusalTexts} onClear={clear} />
      {foreignWarehouse && phase.name !== 'unknown' && <ForeignDraft warehouse={foreignWarehouse} />}
      {postponedOrder && <PostponedOrder order={postponedOrder} onBegin={beginPostponed} />}
      {/* While the fate of the document is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={describePeople(choices.users)}
            placeholder={formTexts.chooseUser}
            goneText={formTexts.goneFromList}
            mistake={isChecked && mistakes.isUserMissing ? choiceMistakes.user : undefined}
            onValue={(userId) => form.choose({ userId })}
          />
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
                onValue={(id) => form.chooseOrder(offered.find((one) => one.id === id))}
              />
              {isEditing && <OrderHint order={order} now={receivable.now} isOrderOffered={offered.length > 0} />}
            </>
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
        {notCome.length > 0 && <NotCome lines={notCome} onReturn={isEditing ? form.returnLine : undefined} />}
        {isEditing &&
          (entered.lines.length < MOST_LINES ? (
            <button type="button" onClick={form.addLine} className={secondButton}>
              <Plus aria-hidden className="size-5" />
              {formTexts.addLine}
            </button>
          ) : (
            <p className="px-2 text-[15px] text-muted-foreground">{formTexts.mostLines}</p>
          ))}
      </fieldset>
      <ActionBar
        summary={<Sum amount={formatMoney(toExactNumber(sumOfDocument(kind, entered.lines)))} />}
        warning={isChecked && mistakes.count > 0 ? formTexts.mistakes : undefined}
      >
        <MainButton phase={phase} name={texts.send} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

function Sum({ amount }: { readonly amount: string }) {
  return (
    <p className="flex min-w-24 flex-col px-1 md:mr-auto">
      <span className="text-sm text-muted-foreground">{formTexts.sum}</span>
      <span className="num text-lg leading-tight font-medium">{amount}</span>
    </p>
  );
}
