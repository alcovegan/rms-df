import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { orderInAddress, RECEIPT_ADDRESS } from '@/addresses.ts';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { useIsHeld } from '@/lib/held.ts';
import { createMemory, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { askOrdersWith, type OrdersReport, pauseOfOrders } from '@/purchases/ask-orders.ts';
import { rightsOf, usePerson, useRights } from '@/session/person-context.ts';
import type { Person } from '@/session/person.ts';

import { isComplete } from './ask-stock.ts';
import { ChoicesTrouble } from './ChoicesTrouble.tsx';
import type { CountedItems } from './ask-counted-items.ts';
import type { DocumentForm, FormState } from './document-form.ts';
import { documentFormOf } from './document-forms.ts';
import { DocumentFields } from './DocumentFields.tsx';
import type { DocumentKind } from './entered-document.ts';
import { rememberWarehouse } from './remembered-warehouse.ts';
import { RecordedDocument } from './RecordedDocument.tsx';
import { documentTexts } from './texts.ts';
import { useChoices } from './use-choices.ts';
import { useCountedItems } from './use-counted-items.ts';
import { useSuggestedWarehouse } from './use-suggested-warehouse.ts';
import { KEEPING, RECEIVING } from './warehouse-uses.ts';

const ordersMemory = createMemory<OrdersReport>();

export function ReceiptPage() {
  return <DocumentPage kind="goods_receipt" />;
}

export function OpeningPage() {
  return <DocumentPage kind="stocktake" />;
}

function DocumentPage({ kind }: { readonly kind: DocumentKind }) {
  const form = usePersonalForm(documentFormOf[kind]);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { may } = useRights();
  // Another role is another page. Only a form that is held after its role was taken stays, and then as it was.
  const [seesOrders] = useState(() => may('purchase_orders'));
  const { heading, explanation } = documentTexts[kind];
  const startNext = (): void => {
    form.startNext();
    // It was asked for while the last receipt was still on its way.
    form.beginPostponedOrder();
  };

  return (
    <>
      <PageHeading explanation={formState.phase.name === 'editing' && explanation}>{heading}</PageHeading>
      {formState.phase.name === 'recorded' ? (
        <RecordedDocument kind={kind} {...formState.phase} isEarlier={formState.entered.isEarlier ?? false} onNext={startNext} />
      ) : kind === 'goods_receipt' && !seesOrders ? (
        <ReceiptWithoutOrders kind={kind} form={form} formState={formState} />
      ) : kind === 'goods_receipt' ? (
        <OpenReceipt kind={kind} form={form} formState={formState} />
      ) : (
        <OpenDocument kind={kind} form={form} formState={formState} />
      )}
    </>
  );
}

interface OpenDocumentProps {
  readonly kind: DocumentKind;
  readonly form: DocumentForm;
  readonly formState: FormState;
  /** Only for a receipt. */
  readonly orders?: QuestionView<OrdersReport>;
  /** The address has named an order that nobody knows. */
  readonly isOrderUnknown?: boolean;
  /** Only for a receipt, and not there as long as nobody has told it. */
  readonly counted?: CountedItems | undefined;
}

/** For somebody who does not see the orders. A draft from before, when they did, goes on without its order: the server would not take it. */
function ReceiptWithoutOrders(props: Omit<OpenDocumentProps, 'orders' | 'isOrderUnknown' | 'counted'>) {
  const { form, formState } = props;
  const { phase, entered } = formState;
  const hasOrder = phase.name === 'editing' && !!entered.purchaseOrderId;
  useEffect(() => {
    if (hasOrder) form.chooseOrder(undefined);
  }, [hasOrder, form]);
  const counted = useCountedItems(entered.warehouseId, phase.name === 'editing' && phase.refusal !== undefined);
  return <OpenDocument {...props} counted={counted} />;
}

/** Only orders for a warehouse where the person receives goods: an order of another one is to this form like one that is not there. */
async function askReceivable(person: Person, orderId: string): ReturnType<typeof askOrdersWith> {
  const answer = await askOrdersWith(fetch, orderId);
  if (answer.state !== 'answered') return answer;
  const { may } = rightsOf(person);
  return { ...answer, data: { ...answer.data, orders: answer.data.orders.filter(({ warehouse }) => may(RECEIVING.section, RECEIVING.level, warehouse.venueId)) } };
}

/**
 * Whoever receives goods first tells for which order they have come. The page keeps asking: somebody else may receive a part of
 * the same order meanwhile.
 */
function OpenReceipt(props: Omit<OpenDocumentProps, 'orders' | 'isOrderUnknown' | 'counted'>) {
  const { form, formState } = props;
  const [wantedId, setWantedId] = useState(() => orderInAddress(window.location.search));
  const [isOrderUnknown, setOrderUnknown] = useState(false);
  const orderId = wantedId || (formState.entered.purchaseOrderId ?? '');
  const person = usePerson();
  const ask = useCallback(async () => {
    const answer = await askReceivable(person, orderId);
    // The person may have gone to another page meanwhile, and then nothing begins behind their back.
    const isStillWanted = wantedId !== '' && window.location.pathname === RECEIPT_ADDRESS && orderInAddress(window.location.search) === wantedId;
    if (answer.state !== 'answered' || !isStillWanted) return answer;
    const order = answer.data.orders.find(({ id }) => id === wantedId);
    if (order && form.beginOrder(order)) rememberWarehouse(order.warehouse.id);
    // The form has it now. Left in the address it would begin once more after a reload, also when it is recorded already.
    window.history.replaceState(null, '', RECEIPT_ADDRESS);
    setOrderUnknown(!order);
    setWantedId('');
    return answer;
  }, [orderId, wantedId, form, person]);
  const orders = useQuestion(ordersMemory, ask, pauseOfOrders);
  const { phase, entered } = formState;
  const counted = useCountedItems(entered.warehouseId, phase.name === 'editing' && phase.refusal !== undefined);
  // Until then the form is not about the right order yet.
  return <OpenDocument {...props} orders={wantedId === '' ? orders : { ...orders, data: undefined }} isOrderUnknown={isOrderUnknown} counted={counted} />;
}

/** The form itself, as soon as there is something to choose from. */
function OpenDocument({ kind, form, formState, orders, isOrderUnknown = false, counted }: OpenDocumentProps) {
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const { state, choices } = useChoices(refusal === 'not_found', kind === 'goods_receipt' ? RECEIVING : KEEPING);
  useSuggestedWarehouse(form.suggestWarehouse, choices);
  // What stands beside the typed values was told to somebody with another role.
  const isHeld = useIsHeld();

  if (choices && isComplete(choices) && (!orders || orders.data)) {
    const receivable = !isHeld && orders?.data && { orders: orders.data.orders, now: orders.now };
    return <DocumentFields kind={kind} form={form} formState={formState} choices={choices} receivable={receivable || undefined} isOrderUnknown={isOrderUnknown} counted={isHeld ? undefined : counted} />;
  }
  return (
    <ChoicesTrouble state={state === 'answered' && orders ? orders.state : state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && documentTexts[kind].unknownWithoutForm}
    </ChoicesTrouble>
  );
}
