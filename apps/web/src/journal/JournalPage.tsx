import { NotebookPen } from 'lucide-react';

import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { formatMoment } from '@/lib/format.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { formatPrice, formatQuantity } from '@/stock/format.ts';

import { askJournal, type JournalEntry, type JournalLine } from './ask-journal.ts';
import { actionNames, emptyJournalText, journalTexts } from './texts.ts';

const memory: Memory<{ entries: readonly JournalEntry[] }> = { data: undefined };
const ask = () => askJournal(fetch);
/** The whole journal comes every time, and that is a lot for the mobile internet. */
const USUAL_PAUSE_MS = 30_000;

export function JournalPage() {
  const { state, data, now } = useQuestion(memory, ask, USUAL_PAUSE_MS);
  const entries = data?.entries;
  const isDown = state === 'server-down' || state === 'database-down';

  return (
    <main className="flex flex-1 flex-col gap-3 pb-12 sm:gap-4">
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
        <h1 className="text-3xl font-medium tracking-tight">{journalTexts.heading}</h1>
        {entries && entries.length > 0 && <p className="text-[15px] text-pretty text-muted-foreground">{journalTexts.explanation}</p>}
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{entries && entries.length > 0 && journalTexts.olderData}</ConnectionNotice>}
      </div>
      {!entries && !isDown && <LoadingCard text={journalTexts.loading} />}
      {entries?.length === 0 && !isDown && (
        <EmptyCard Icon={NotebookPen} heading={emptyJournalText.heading}>
          {emptyJournalText.explanation}
        </EmptyCard>
      )}
      {entries && entries.length > 0 && (
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <Entry key={entry.id} entry={entry} now={now} />
          ))}
        </ul>
      )}
    </main>
  );
}

/** A phone sends a document at once. If it was recorded much later, both moments matter. */
const NOTABLE_DELAY_MS = 5 * 60_000;

function Entry({ entry, now }: { readonly entry: JournalEntry; readonly now: Date }) {
  const { at, happenedAt, userName, action, warehouseName } = entry;
  const isLate = Date.parse(at) - Date.parse(happenedAt) > NOTABLE_DELAY_MS;
  return (
    <li>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[17px] font-medium tracking-tight">{actionNames[action]}</h2>
            <time dateTime={at} className="num text-[15px] text-muted-foreground">
              {formatMoment(at, now)}
            </time>
          </div>
          <p className="text-[15px] text-muted-foreground wrap-anywhere">{userName}</p>
          <p className="text-[15px] text-muted-foreground wrap-anywhere">{warehouseName}</p>
          {isLate && (
            <p className="text-[15px] text-muted-foreground">
              {journalTexts.happened} <span className="num">{formatMoment(happenedAt, now)}</span>
            </p>
          )}
        </div>
        <Lines lines={entry.lines} />
      </Card>
    </li>
  );
}

/** A large delivery must not push the other entries off the screen. */
const SHOWN_LINES = 5;

function Lines({ lines }: { readonly lines: readonly JournalLine[] }) {
  const isLong = lines.length > SHOWN_LINES + 1;
  const shown = isLong ? lines.slice(0, SHOWN_LINES) : lines;
  return (
    <div className="border-t pt-3">
      <LineList lines={shown} />
      {isLong && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium underline underline-offset-4">
            {journalTexts.more} {lines.length - SHOWN_LINES}
          </summary>
          <LineList lines={lines.slice(SHOWN_LINES)} />
        </details>
      )}
    </div>
  );
}

function LineList({ lines }: { readonly lines: readonly JournalLine[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {lines.map(({ name, unit, quantity, price }, place) => (
        // The same item may come twice, and entries never change, so the place is enough.
        <li key={place} className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
          <span className="min-w-0 wrap-anywhere">{name}</span>
          <span className="ml-auto flex flex-wrap justify-end gap-x-3">
            <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
            <span className="num text-muted-foreground">{formatPrice(price, unit)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
