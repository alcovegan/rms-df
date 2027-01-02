import { DatabaseZap, FileQuestionMark, FileWarning, LockKeyhole, type LucideIcon, ServerOff } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

import { JOURNAL_ADDRESS } from '@/addresses.ts';
import { Notice } from '@/components/Notice.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { useIsHeld } from '@/lib/held.ts';
import { cn } from '@/lib/utils.ts';
import { useOpens } from '@/use-opens.ts';

import type { Refusal, Shortage, Trouble } from './send.ts';
import { commonRefusals, type FateTexts, notAcceptedTexts, type RefusalTexts, sendingTexts, troubleHeadings } from './texts.ts';

/** What the parts below need to know of a form, whatever it sends. */
export interface ShownPhase {
  readonly name: 'editing' | 'sending' | 'unknown' | 'recorded';
  readonly refusal?: Refusal | undefined;
  readonly shortages?: readonly Shortage[] | undefined;
  readonly trouble?: Trouble | undefined;
  readonly wasUnknown?: boolean | undefined;
}

interface MainButtonProps {
  readonly phase: ShownPhase;
  /** What the button does when nothing special has happened. */
  readonly name: string;
  readonly asAnother?: string;
  readonly onSend: () => void;
  readonly onAnother: () => void;
}

/** The only main button. If the id is taken, sending again would not help, so another action takes its place. */
export function MainButton({ phase, name, asAnother = sendingTexts.asAnother, onSend, onAnother }: MainButtonProps) {
  // A button as wide as the window would look like a bar and not like a button.
  const look = cn(mainButton, 'min-h-14 grow text-[17px] md:max-w-96');
  if (phase.name === 'editing' && phase.refusal === 'recorded_differently') {
    return (
      <button type="button" onClick={onAnother} className={look}>
        {asAnother}
      </button>
    );
  }
  const names = { sending: sendingTexts.sending, unknown: sendingTexts.repeat, editing: name, recorded: name };
  return (
    <button type="button" onClick={onSend} disabled={phase.name === 'sending'} className={look}>
      {names[phase.name]}
    </button>
  );
}

interface ActionBarProps {
  /** Beside the button, for example the sum of a document. */
  readonly summary?: ReactNode;
  readonly warning: string | undefined;
  /** Something to look at before pressing the button. Nothing is wrong, so a warning takes its place. */
  readonly note?: string | undefined;
  readonly children: ReactNode;
}

/** Stays at the lower edge of the screen, where the thumb is, however long the form is. */
export function ActionBar({ summary, warning, note, children }: ActionBarProps) {
  // Nobody can press anything in it.
  if (useIsHeld()) return undefined;
  return (
    <div
      data-action-bar
      className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-2 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:mt-0 sm:px-0 sm:pb-5"
    >
      {warning !== undefined && (
        <p aria-live="polite" className="px-1 text-sm text-bad md:text-right">
          {warning}
        </p>
      )}
      {warning === undefined && note !== undefined && <p className="px-1 text-sm md:text-right">{note}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 md:justify-end">
        {summary}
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

function findTrouble({ name, trouble }: ShownPhase): keyof typeof troubleHeadings | undefined {
  if (name === 'unknown') return trouble ?? 'forgotten';
  return name === 'editing' ? trouble : undefined;
}

interface PhaseNoticeProps {
  readonly phase: ShownPhase;
  readonly fate: Pick<FateTexts, 'notSent' | 'unknown'>;
  readonly refusals: RefusalTexts;
  /** What the button for `onClear` is called. */
  readonly clear?: string;
  readonly onClear: () => void;
  /** Something is written for a warehouse that is not among those of the person any more. */
  readonly isPlaceClosed?: boolean;
  /** More about a refusal than words that are always the same. */
  readonly children?: ReactNode;
}

/** What has become of the last sending, if it did not work out. Takes the focus: the button is far away from it. */
export function PhaseNotice({ phase, fate, refusals, clear = sendingTexts.clear, onClear, isPlaceClosed = false, children }: PhaseNoticeProps) {
  const notice = useRef<HTMLDivElement>(null);
  const isHeld = useIsHeld();
  const isNotAccepted = isHeld || phase.refusal === 'not_allowed' || (phase.name === 'editing' && isPlaceClosed);
  const refusal = phase.name === 'editing' && !isNotAccepted ? phase.refusal : undefined;
  const refused: RefusalTexts[Refusal] = refusal && (refusals[refusal] ?? commonRefusals.invalid_request);
  const hasJournal = useOpens()(JOURNAL_ADDRESS);
  const trouble = isNotAccepted ? undefined : findTrouble(phase);
  const isShown = isNotAccepted || refused !== undefined || trouble !== undefined;
  useEffect(() => {
    if (!isShown) return;
    window.scrollTo(0, 0);
    notice.current?.focus({ preventScroll: true });
  }, [isShown]);

  return (
    <div ref={notice} tabIndex={-1} className="outline-none empty:hidden">
      {trouble !== undefined && (
        <Notice Icon={troubleIcons[trouble]} heading={troubleHeadings[trouble]}>
          {phase.name === 'unknown' ? fate.unknown : fate.notSent}
        </Notice>
      )}
      {isNotAccepted && (
        <Notice Icon={LockKeyhole} heading={notAcceptedTexts.heading}>
          {(phase.name === 'unknown' || phase.wasUnknown) && <p>{notAcceptedTexts.wasUnknown}</p>}
          <p>{notAcceptedTexts.explanation}</p>
          {phase.name === 'editing' && !isHeld && (
            <button type="button" onClick={onClear} className={cn(secondButton, 'mt-4')}>
              {clear}
            </button>
          )}
        </Notice>
      )}
      {refused && (
        <Notice Icon={FileWarning} heading={refused.heading}>
          <p>{(!hasJournal && refused.withoutJournal) || refused.explanation}</p>
          {children}
          {/* Here and not in the bar below: a thumb that goes for the main button must not empty the form. */}
          <button type="button" onClick={onClear} className={cn(secondButton, 'mt-4')}>
            {clear}
          </button>
        </Notice>
      )}
    </div>
  );
}
