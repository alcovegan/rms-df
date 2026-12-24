import { DatabaseZap, FilePen, FileQuestionMark, FileWarning, type LucideIcon, Plus, ServerOff } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { Notice } from '@/components/Notice.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoney } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';

import type { Choices } from './ask-stock.ts';
import type { DocumentForm, FormPhase, FormState } from './document-form.ts';
import { DocumentLine } from './DocumentLine.tsx';
import { type DocumentKind, findForeignWarehouse, findMistakes, MOST_LINES, sumOfDocument, toExactNumber } from './entered-document.ts';
import { ChoiceField } from './fields.tsx';
import { readRememberedWarehouse, rememberWarehouse } from './remembered-warehouse.ts';
import { choiceMistakes, describeForeignDraft, documentTexts, formTexts, refusalTexts, troubleHeadings } from './texts.ts';

interface DocumentFieldsProps {
  readonly kind: DocumentKind;
  readonly form: DocumentForm;
  readonly formState: FormState;
  readonly choices: Choices;
}

export function DocumentFields({ kind, form, formState: { entered, phase }, choices }: DocumentFieldsProps) {
  const fields = useRef<HTMLFieldSetElement>(null);
  /** How many times somebody has tried to send a document with mistakes. From the first one on all of them are shown. */
  const [attempts, setAttempts] = useState(0);
  /** The warehouse that was chosen last, here or on the page of the stock. */
  const [chosenWarehouseId, setChosenWarehouseId] = useState(readRememberedWarehouse);
  const isChecked = attempts > 0;
  useEffect(() => {
    const wrong = attempts > 0 && fields.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!wrong) return;
    wrong.focus({ preventScroll: true });
    // The browser itself would leave it under the bar at the lower edge. In the middle there is room for the message too.
    wrong.scrollIntoView({ block: 'center' });
  }, [attempts]);

  const texts = documentTexts[kind];
  const mistakes = findMistakes(kind, entered, choices);
  const foreignWarehouse = findForeignWarehouse(entered, choices.warehouses, chosenWarehouseId);
  const users = choices.users.map(({ id, name, position }) => ({ id, name: `${name}, ${position}` }));

  const send = (): void => {
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      setAttempts(attempts + 1);
      return;
    }
    setAttempts(0);
    void form.send();
  };
  const clear = (): void => {
    // The empty form has not been checked yet.
    setAttempts(0);
    form.clear();
  };
  const chooseWarehouse = (warehouseId: string): void => {
    rememberWarehouse(warehouseId);
    setChosenWarehouseId(warehouseId);
    form.choose({ warehouseId });
  };

  return (
    <>
      <PhaseNotice kind={kind} phase={phase} onClear={clear} />
      {foreignWarehouse && phase.name !== 'unknown' && (
        <Card className="flex-row items-start gap-3 p-4 text-[15px] leading-snug shadow-card ring-0 sm:p-5">
          <FilePen aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p className="min-w-0 text-pretty wrap-anywhere">{describeForeignDraft(foreignWarehouse.name)}</p>
        </Card>
      )}
      {/* While the fate of the document is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={users}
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
        </Card>
        {entered.lines.map((line, index) => (
          <DocumentLine
            key={line.key}
            kind={kind}
            number={index + 1}
            line={line}
            stockItems={choices.stockItems}
            mistakes={mistakes.lines[index] ?? {}}
            isChecked={isChecked}
            onChange={(change) => form.changeLine(line.key, change)}
            onRemove={entered.lines.length > 1 ? () => form.removeLine(line.key) : undefined}
          />
        ))}
        {phase.name === 'editing' &&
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
        sum={formatMoney(toExactNumber(sumOfDocument(kind, entered.lines)))}
        warning={isChecked && mistakes.count > 0 ? formTexts.mistakes : undefined}
      >
        <MainButton phase={phase} name={texts.send} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

interface MainButtonProps {
  readonly phase: FormPhase;
  /** What the button does when nothing special has happened. */
  readonly name: string;
  readonly onSend: () => void;
  readonly onAnother: () => void;
}

/** The only main button. If the id is taken, sending again would not help, so another action takes its place. */
function MainButton({ phase, name, onSend, onAnother }: MainButtonProps) {
  const look = cn(mainButton, 'min-h-14 grow text-[17px]');
  if (phase.name === 'editing' && phase.refusal === 'recorded_differently') {
    return (
      <button type="button" onClick={onAnother} className={look}>
        {formTexts.asAnother}
      </button>
    );
  }
  const names = { sending: formTexts.sending, unknown: formTexts.repeat, editing: name, recorded: name };
  return (
    <button type="button" onClick={onSend} disabled={phase.name === 'sending'} className={look}>
      {names[phase.name]}
    </button>
  );
}

interface ActionBarProps {
  readonly sum: string;
  readonly warning: string | undefined;
  readonly children: ReactNode;
}

/** Stays at the lower edge of the screen, where the thumb is, however long the document is. */
function ActionBar({ sum, warning, children }: ActionBarProps) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-2 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:mt-0 sm:px-2">
      {warning !== undefined && (
        <p aria-live="polite" className="px-1 text-sm text-bad">
          {warning}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="flex min-w-24 flex-col px-1">
          <span className="text-sm text-muted-foreground">{formTexts.sum}</span>
          <span className="num text-lg leading-tight font-medium">{sum}</span>
        </p>
        {children}
      </div>
    </div>
  );
}

const troubleIcons: Readonly<Record<keyof typeof troubleHeadings, LucideIcon>> = {
  'server-down': ServerOff,
  'database-down': DatabaseZap,
  forgotten: FileQuestionMark,
};

function findTrouble(phase: FormPhase): keyof typeof troubleHeadings | undefined {
  if (phase.name === 'unknown') return phase.trouble ?? 'forgotten';
  return phase.name === 'editing' ? phase.trouble : undefined;
}

interface PhaseNoticeProps {
  readonly kind: DocumentKind;
  readonly phase: FormPhase;
  readonly onClear: () => void;
}

/** What has become of the last sending, if it did not work out. Takes the focus: the button is far away from it. */
function PhaseNotice({ kind, phase, onClear }: PhaseNoticeProps) {
  const notice = useRef<HTMLDivElement>(null);
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const trouble = findTrouble(phase);
  const isShown = refusal !== undefined || trouble !== undefined;
  useEffect(() => {
    if (!isShown) return;
    window.scrollTo(0, 0);
    notice.current?.focus({ preventScroll: true });
  }, [isShown]);

  return (
    <div ref={notice} tabIndex={-1} className="outline-none empty:hidden">
      {trouble !== undefined && (
        <Notice Icon={troubleIcons[trouble]} heading={troubleHeadings[trouble]}>
          {phase.name === 'unknown' ? documentTexts[kind].unknown : documentTexts[kind].notSent}
        </Notice>
      )}
      {refusal !== undefined && (
        <Notice Icon={FileWarning} heading={refusalTexts[refusal].heading}>
          <p>{refusalTexts[refusal].explanation}</p>
          {/* Here and not in the bar below: a thumb that goes for the main button must not empty the form. */}
          <button type="button" onClick={onClear} className={cn(secondButton, 'mt-4')}>
            {formTexts.clear}
          </button>
        </Notice>
      )}
    </div>
  );
}
