import { NotebookPen } from 'lucide-react';
import { useSyncExternalStore } from 'react';

import { correctionAddress, countAddress, shiftAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mayCorrect } from '@/correction/may-correct.ts';
import { inOrderOfResult } from '@/count/describe-difference.ts';
import { DifferenceText } from '@/count/DifferenceText.tsx';
import { secondButton } from '@/lib/button-look.ts';
import { onForgetting, watchForgetting } from '@/lib/forgetting.ts';
import { formatCalendarDay, formatMoment, formatMoney, formatPlainPercent, formatPortions, localDayOf } from '@/lib/format.ts';
import { createMemory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { describeTerm } from '@/purchases/term.ts';
import { describeWorth } from '@/reviews/worth.ts';
import { useRights } from '@/session/person-context.ts';
import { countReceipts } from '@/shifts/format.ts';
import { hasSameNumbers } from '@/shifts/same-numbers.ts';
import { shiftTexts } from '@/shifts/texts.ts';
import { AboutPerson, PersonEntry } from '@/people/PersonEntry.tsx';
import { formatPrice, formatQuantity } from '@/stock/format.ts';
import { describeAddedDetails, describeChange } from '@/structure/describe-entry.ts';
import { describeAdded, kindNames } from '@/structure/texts.ts';
import { describeExtraCost, describePrices } from '@/to-deal-with/describe-rise.ts';

import { askJournal, type JournalEntry, type JournalLine, type JournalPart } from './ask-journal.ts';
import { createJournalList, type JournalList } from './journal-list.ts';
import { actionNames, emptyJournalText, journalTexts, olderTroubles } from './texts.ts';

const memory = createMemory<JournalPart>();
/** Lives as long as the tab: whoever comes back from a correction finds the place in it again. */
const journal = createJournalList((before) => askJournal(fetch, before));
onForgetting(journal.forget);
const ask = async () => {
  const isForgotten = watchForgetting();
  const answer = await askJournal(fetch);
  if (answer.state === 'answered' && !isForgotten()) journal.takeLatest(answer.data);
  return answer;
};
/** A hundred entries come every time, and that is a lot for the mobile internet. */
const USUAL_PAUSE_MS = 30_000;

export function JournalPage() {
  const { state, now } = useQuestion(memory, ask, USUAL_PAUSE_MS);
  const { part, older } = useSyncExternalStore(journal.subscribe, journal.getState);
  const entries = part?.entries;
  const isDown = state === 'server-down' || state === 'database-down';

  return (
    <>
      <PageHeading explanation={entries && entries.length > 0 && journalTexts.explanation}>{journalTexts.heading}</PageHeading>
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
      {part?.hasOlder && <OlderEntries state={older} />}
    </>
  );
}

/** At the end of the list. What it brings comes above it, so nothing that a person looks at moves. */
function OlderEntries({ state }: { readonly state: JournalList['older'] }) {
  const isLoading = state === 'loading';
  return (
    <div className="flex flex-col items-center gap-3">
      <p aria-live="polite" className="px-2 text-center text-[15px] text-pretty text-bad empty:hidden">
        {(state === 'server-down' || state === 'database-down') && olderTroubles[state]}
      </p>
      {/* Not `disabled`: the focus would be lost. A second press asks nothing. */}
      <button type="button" aria-disabled={isLoading} onClick={() => void journal.showOlder()} className={cn(secondButton, 'max-sm:w-full')}>
        {isLoading ? journalTexts.loadingOlder : journalTexts.showOlder}
      </button>
    </div>
  );
}

/** A phone sends a document at once. If it was recorded much later, both moments matter. */
const NOTABLE_DELAY_MS = 5 * 60_000;

function Entry({ entry, now }: { readonly entry: JournalEntry; readonly now: Date }) {
  const { at, userName, action } = entry;
  const { may } = useRights();
  return (
    <li>
      <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:gap-x-10">
        <div className="flex flex-col gap-0.5 text-[15px] text-muted-foreground">
          <div className="flex items-baseline justify-between gap-4 md:flex-wrap">
            <h2 className="text-[17px] font-medium tracking-tight text-foreground">{actionNames[action]}</h2>
            <time dateTime={at} className="num">
              {formatMoment(at, now)}
            </time>
          </div>
          <p className="wrap-anywhere">{userName ?? journalTexts.till}</p>
          <About entry={entry} now={now} />
        </div>
        <div className="flex flex-col gap-2 border-t pt-3 md:border-t-0 md:pt-0">
          {entry.action === 'shift_corrected' && <CorrectedShift entry={entry} />}
          <Made entry={entry} />
          {entry.action === 'agreed_price_recorded' && <AgreedPrice entry={entry} />}
          {entry.action === 'food_cost_target_recorded' && <Target entry={entry} />}
          {entry.action === 'structure_added' && <Added entry={entry} />}
          {entry.action === 'structure_changed' && entry.changes.map((change) => <p key={change.field} className="text-base leading-snug text-pretty wrap-anywhere">{describeChange(change)}</p>)}
          <PersonEntry entry={entry} />
          {entry.lines.length > 0 && <Lines lines={entry.action === 'stock_count_recorded' ? inOrderOfResult(entry.lines) : entry.lines} now={now} />}
          {entry.action === 'stock_count_recorded' && (
            <AppLink href={countAddress(entry.documentId)} where={entry.venueId} className={ENTRY_LINK}>
              {journalTexts.openCount}
            </AppLink>
          )}
          {(entry.action === 'goods_receipt_recorded' || entry.action === 'stocktake_recorded') && mayCorrect(may, KINDS[entry.action], entry.venueId) && (
            <AppLink href={correctionAddress(entry.documentId)} where={entry.venueId} className={ENTRY_LINK}>
              {journalTexts.correct}
            </AppLink>
          )}
        </div>
      </Card>
    </li>
  );
}

/** Those with prices that somebody has written. */
const KINDS = { goods_receipt_recorded: 'goods_receipt', stocktake_recorded: 'stocktake' } as const;

const ENTRY_LINK = '-mb-2 flex min-h-11 items-center self-start text-[15px] font-medium underline underline-offset-4 md:self-end';

type ShiftEntry = Extract<JournalEntry, { readonly action: 'shift_corrected' }>;
type DocumentEntry = Extract<JournalEntry, { readonly documentId: string }>;

/** When it counts, or where it has happened. */
function About({ entry, now }: { readonly entry: JournalEntry; readonly now: Date }) {
  // Every line of a review names its own warehouse, and something new is named on the other side.
  if (entry.action === 'shortage_reviewed' || entry.action === 'price_rise_reviewed' || entry.action === 'structure_added') return undefined;
  if (entry.action === 'structure_changed') {
    return (
      <p className="wrap-anywhere">
        {kindNames[entry.kind]}: {entry.name}
      </p>
    );
  }
  if (entry.action === 'user_added' || entry.action === 'user_changed' || entry.action === 'role_changed' || entry.action === 'invitation_given' || entry.action === 'password_set') return <AboutPerson entry={entry} />;
  const today = localDayOf(now.toISOString());
  if (entry.action === 'recipe_recorded') {
    return (
      <p>
        {journalTexts.validFrom} <span className="num">{formatCalendarDay(entry.validFrom, today)}</span>
      </p>
    );
  }
  if (entry.action === 'food_cost_target_recorded') {
    return (
      <>
        <p className="wrap-anywhere">{entry.venue.name}</p>
        <p>
          {journalTexts.validFrom} <span className="num">{formatCalendarDay(entry.validFrom, today)}</span>
        </p>
      </>
    );
  }
  if (entry.action === 'agreed_price_recorded') {
    return (
      <>
        <Supplier name={entry.supplier.name} />
        <p>
          {journalTexts.valid} {describeTerm(entry, today)}
        </p>
      </>
    );
  }
  if (entry.action === 'purchase_order_recorded') {
    return (
      <>
        <Supplier name={entry.supplier.name} />
        <p className="wrap-anywhere">{entry.warehouseName}</p>
      </>
    );
  }
  if (entry.action !== 'shift_corrected') return <Place entry={entry} now={now} />;
  const { accountingDay } = entry.shift;
  if (accountingDay === null) return undefined;
  return (
    <p>
      {journalTexts.shiftOf} <span className="num">{formatCalendarDay(accountingDay, today)}</span>
    </p>
  );
}

/** What the till had said and what it says now. The rest stands on the page of the shift. */
function CorrectedShift({ entry }: { readonly entry: ShiftEntry }) {
  const { shift, total, previousTotal, receiptCount, previousReceiptCount } = entry;
  return (
    <>
      <p className="text-base leading-snug font-medium">
        {journalTexts.shift} <span className="num">{shift.number}</span>
      </p>
      <dl className="flex flex-col gap-1 text-[15px]">
        <ShiftSum name={journalTexts.before} total={previousTotal} receiptCount={previousReceiptCount} />
        <ShiftSum name={journalTexts.after} total={total} receiptCount={receiptCount} />
      </dl>
      {hasSameNumbers(entry, { total: previousTotal, receiptCount: previousReceiptCount }) && (
        <p className="text-[15px] text-pretty">{shiftTexts.sameNumbers}</p>
      )}
      <AppLink href={shiftAddress(shift.id)} className={ENTRY_LINK}>
        {journalTexts.openShift}
      </AppLink>
    </>
  );
}

function ShiftSum({ name, total, receiptCount }: Pick<ShiftEntry, 'total' | 'receiptCount'> & { readonly name: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <dt className="text-muted-foreground">{name}</dt>
      <dd>
        <span className="num font-medium">{formatMoney(total)}</span>, <span className="num">{countReceipts(receiptCount)}</span>
      </dd>
    </div>
  );
}

function Supplier({ name }: { readonly name: string }) {
  return (
    <p className="wrap-anywhere">
      {journalTexts.supplier} {name}
    </p>
  );
}

/** Whether a receipt had an order. Nothing about receipts from before the orders: nobody was asked then. */
function Purchase({ entry }: { readonly entry: DocumentEntry }) {
  if (entry.action !== 'goods_receipt_recorded' || entry.purchase === undefined) return undefined;
  if (entry.purchase !== null) return <Supplier name={entry.purchase.supplierName} />;
  return (
    <p className="mt-1">
      <span className="inline-flex min-h-6 items-center rounded-full bg-bad-soft px-2.5 text-[13px] font-medium whitespace-nowrap text-bad">
        {journalTexts.offAgreement}
      </span>
    </p>
  );
}

function Place({ entry, now }: { readonly entry: DocumentEntry; readonly now: Date }) {
  const { at, happenedAt, warehouseName, action } = entry;
  // A correction is always later than its document, so then the moment tells which one it is.
  const isNotable = action === 'price_corrected' || Date.parse(at) - Date.parse(happenedAt) > NOTABLE_DELAY_MS;
  return (
    <>
      <p className="wrap-anywhere">{warehouseName}</p>
      {isNotable && (
        <p>
          {action === 'price_corrected' ? journalTexts.documentOf : journalTexts.happened}{' '}
          <span className="num">{formatMoment(happenedAt, now)}</span>
        </p>
      )}
      <Purchase entry={entry} />
    </>
  );
}

function AgreedPrice({ entry: { item, price } }: { readonly entry: Extract<JournalEntry, { readonly action: 'agreed_price_recorded' }> }) {
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
      <span className="min-w-0 wrap-anywhere">{item.name}</span>
      <span className="num ml-auto font-medium">{formatPrice(price, item.unit)}</span>
    </p>
  );
}

function Target({ entry: { percent, previousPercent } }: { readonly entry: Extract<JournalEntry, { readonly action: 'food_cost_target_recorded' }> }) {
  return (
    <p className="text-base leading-snug">
      {journalTexts.target} <span className="num font-medium">{formatPlainPercent(percent)}</span>
      {previousPercent !== null && (
        <>
          , {journalTexts.previousTarget} <span className="num">{formatPlainPercent(previousPercent)}</span>
        </>
      )}
    </p>
  );
}

/** Something new in the structure of the group, with everything that it was added with. */
function Added({ entry }: { readonly entry: Extract<JournalEntry, { readonly action: 'structure_added' }> }) {
  return (
    <>
      <p className="text-base leading-snug font-medium wrap-anywhere">{describeAdded(entry.kind, entry.name)}</p>
      {describeAddedDetails(entry).map((text) => (
        <p key={text} className="text-[15px] wrap-anywhere">
          {text}
        </p>
      ))}
    </>
  );
}

/** What a cooking has made or what comes out of a recipe. The lines below are what it takes. */
function Made({ entry }: { readonly entry: JournalEntry }) {
  if (entry.action !== 'cooking_recorded' && entry.action !== 'recipe_recorded') return undefined;
  const isRecipe = entry.action === 'recipe_recorded';
  const dish = isRecipe ? entry.dish : undefined;
  const { preparation } = entry;
  return (
    <>
      <p className="text-base leading-snug font-medium wrap-anywhere">{dish?.name ?? preparation?.name}</p>
      <p className="text-[15px]">
        {isRecipe ? journalTexts.output : journalTexts.made}{' '}
        <span className="num font-medium">{dish ? formatPortions(dish.portions) : preparation && formatQuantity(preparation.quantity, preparation.unit)}</span>
      </p>
      <p className="text-sm text-muted-foreground">{isRecipe ? journalTexts.ingredients : journalTexts.taken}</p>
    </>
  );
}

/** A large delivery must not push the other entries off the screen. */
const SHOWN_LINES = 5;

interface LinesProps {
  readonly lines: readonly JournalLine[];
  readonly now: Date;
}

function Lines({ lines, now }: LinesProps) {
  const isLong = lines.length > SHOWN_LINES + 1;
  const shown = isLong ? lines.slice(0, SHOWN_LINES) : lines;
  return (
    <div>
      <LineList lines={shown} now={now} />
      {isLong && (
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium underline underline-offset-4">
            {journalTexts.more} {lines.length - SHOWN_LINES}
          </summary>
          <LineList lines={lines.slice(SHOWN_LINES)} now={now} />
        </details>
      )}
    </div>
  );
}

function LineList({ lines, now }: LinesProps) {
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((line, place) => (
        // The same item may come twice, and entries never change, so the place is enough.
        <li key={place} className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]">
          <span className="min-w-0 wrap-anywhere">{line.name}</span>
          {'earlierPrice' in line ? <ReviewedRise line={line} /> : <Amount line={line} now={now} />}
        </li>
      ))}
    </ul>
  );
}

/** From which price to which, and what that has cost. */
function ReviewedRise({ line }: { readonly line: Extract<JournalLine, { readonly earlierPrice: unknown }> }) {
  const { words, amount } = describeExtraCost(line.extraCost);
  return (
    <>
      <span className="ml-auto">
        {words} <span className="num font-medium">{amount}</span>
      </span>
      <p className="w-full">{describePrices(line)}</p>
      <p className="w-full text-sm text-muted-foreground wrap-anywhere">{line.warehouseName}</p>
    </>
  );
}

interface AmountProps {
  readonly line: Exclude<JournalLine, { readonly earlierPrice: unknown }>;
  readonly now: Date;
}

/** How much of it, at which price, and what a count has found. */
function Amount({ line, now }: AmountProps) {
  return (
    <>
      <span className="ml-auto flex flex-wrap justify-end gap-x-3">
        <span className="num font-medium">{formatQuantity(line.quantity, line.unit)}</span>
        {'countedAt' in line && describeWorth(line.cost) !== undefined && <span className="num font-medium">{describeWorth(line.cost)}</span>}
        {'price' in line && <span className="num text-muted-foreground">{formatPrice(line.price, line.unit)}</span>}
        {'previousPrice' in line && (
          <span className="text-muted-foreground">
            {journalTexts.previousPrice} <span className="num">{formatPrice(line.previousPrice, line.unit)}</span>
          </span>
        )}
      </span>
      {'countedAt' in line && (
        <p className="w-full text-sm text-muted-foreground wrap-anywhere">
          {line.warehouseName}, {journalTexts.counted} <span className="num">{formatMoment(line.countedAt, now)}</span>
        </p>
      )}
      {'quantityDifference' in line && (
        <div className="w-full">
          <DifferenceText difference={line} unit={line.unit} />
        </div>
      )}
    </>
  );
}
