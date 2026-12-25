import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { PageHeading } from '@/components/PageHeading.tsx';
import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { askOrdersWith, type OrdersReport, pauseOfOrders } from '@/purchases/ask-orders.ts';

import { isComplete } from './ask-stock.ts';
import { ChoicesTrouble } from './ChoicesTrouble.tsx';
import type { DocumentForm, FormState } from './document-form.ts';
import { documentForms } from './document-forms.ts';
import { DocumentFields } from './DocumentFields.tsx';
import type { DocumentKind } from './entered-document.ts';
import { RecordedDocument } from './RecordedDocument.tsx';
import { documentTexts } from './texts.ts';
import { useChoices } from './use-choices.ts';
import { useSuggestedWarehouse } from './use-suggested-warehouse.ts';

const ordersMemory: Memory<OrdersReport> = { data: undefined };

export function ReceiptPage() {
  return <DocumentPage kind="goods_receipt" />;
}

export function OpeningPage() {
  return <DocumentPage kind="stocktake" />;
}

function DocumentPage({ kind }: { readonly kind: DocumentKind }) {
  const form = documentForms[kind];
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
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
        <RecordedDocument kind={kind} {...formState.phase} onNext={startNext} />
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
}

/**
 * Whoever receives goods first tells for which order they have come. The page keeps asking: somebody else may receive a part of
 * the same order meanwhile.
 */
function OpenReceipt(props: Omit<OpenDocumentProps, 'orders'>) {
  const orderId = props.formState.entered.purchaseOrderId ?? '';
  const ask = useCallback(() => askOrdersWith(fetch, orderId), [orderId]);
  const orders = useQuestion(ordersMemory, ask, pauseOfOrders);
  return <OpenDocument {...props} orders={orders} />;
}

/** The form itself, as soon as there is something to choose from. */
function OpenDocument({ kind, form, formState, orders }: OpenDocumentProps) {
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const { state, choices } = useChoices(refusal === 'user_unknown' || refusal === 'not_found');
  useSuggestedWarehouse(form.suggestWarehouse, choices);

  if (choices && isComplete(choices) && (!orders || orders.data)) {
    const receivable = orders?.data && { orders: orders.data.orders, now: orders.now };
    return <DocumentFields kind={kind} form={form} formState={formState} choices={choices} receivable={receivable} />;
  }
  return (
    <ChoicesTrouble state={state === 'answered' && orders ? orders.state : state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && documentTexts[kind].unknownWithoutForm}
    </ChoicesTrouble>
  );
}
