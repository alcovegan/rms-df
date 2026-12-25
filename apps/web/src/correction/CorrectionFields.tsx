import { FilePen } from 'lucide-react';

import { ChoiceField, NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { priceMistakes, userMistake } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { formatMoment } from '@/lib/format.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { formatPrice, formatQuantity } from '@/stock/format.ts';
import { describePeople } from '@/stock/people.ts';
import { unitNames } from '@/stock/units.ts';

import type { PricedDocument, PricedLine } from './ask-document.ts';
import type { CorrectionForm, CorrectionFormState } from './correction-form.ts';
import { findCorrectionMistakes, isBegunEarlier, shownPrice } from './entered-correction.ts';
import { correctionFate, correctionRefusals, correctionTexts as texts, kindNames } from './texts.ts';

interface CorrectionFieldsProps {
  readonly form: CorrectionForm;
  readonly formState: CorrectionFormState;
  readonly document: PricedDocument;
  readonly now: Date;
  readonly choices: Choices;
}

export function CorrectionFields({ form, formState: { entered, phase }, document, now, choices }: CorrectionFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<string>();
  const mistakes = findCorrectionMistakes(entered, document, choices);
  const isChangedSince = phase.name === 'editing' && phase.refusal !== 'changed_meanwhile' && isBegunEarlier(entered, document);

  const send = (): void => {
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send({ document });
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const warnings = mistakes.isUnchanged && !mistakes.isUserMissing ? texts.unchanged : texts.mistakes;

  return (
    <>
      <PhaseNotice phase={phase} fate={correctionFate} refusals={correctionRefusals} onClear={clear} />
      {isChangedSince && <InfoCard Icon={FilePen}>{texts.changedSince}</InfoCard>}
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <DocumentFacts document={document} now={now} />
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={describePeople(choices.users)}
            placeholder={texts.chooseUser}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isUserMissing ? userMistake : undefined}
            onValue={form.chooseUser}
          />
        </Card>
        <Card className="gap-0 px-4 py-1 shadow-card ring-0 sm:px-5">
          <ul>
            {document.lines.map((line) => {
              const { lineNumber } = line;
              const problem = mistakes.prices.get(lineNumber);
              const isTold = isChecked || (isLeft(String(lineNumber)) && shownPrice(entered, line).trim() !== '');
              return (
                <PriceRow
                  key={lineNumber}
                  line={line}
                  value={shownPrice(entered, line)}
                  mistake={problem && isTold ? priceMistakes[problem] : undefined}
                  onValue={(price) => form.changePrice(lineNumber, price, document)}
                  onLeave={leave(String(lineNumber))}
                />
              );
            })}
          </ul>
        </Card>
      </fieldset>
      <ActionBar warning={isChecked && mistakes.count > 0 ? warnings : undefined}>
        <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

interface DocumentFactsProps {
  readonly document: PricedDocument;
  readonly now: Date;
}

function DocumentFacts({ document: { kind, warehouseName, happenedAt, userName }, now }: DocumentFactsProps) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 px-1 text-[15px]">
      <h2 className="text-lg leading-snug font-medium tracking-tight">
        {kindNames[kind]}, <span className="num">{formatMoment(happenedAt, now)}</span>
      </h2>
      <p className="text-muted-foreground wrap-anywhere">{warehouseName}</p>
      <p className="text-muted-foreground wrap-anywhere">
        {texts.recordedBy} {userName}
      </p>
    </div>
  );
}

interface PriceRowProps {
  readonly line: PricedLine;
  readonly value: string;
  readonly mistake: string | undefined;
  readonly onValue: (price: string) => void;
  readonly onLeave: () => void;
}

function PriceRow({ line: { name, unit, quantity, price }, value, mistake, onValue, onLeave }: PriceRowProps) {
  return (
    <li className="border-b py-4 last:border-b-0">
      <fieldset aria-label={name} className="grid min-w-0 gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-0.5 px-1 md:self-center">
          <p className="text-base leading-snug font-medium wrap-anywhere">{name}</p>
          <p className="flex flex-wrap gap-x-4 text-[15px] text-muted-foreground">
            <span className="num">{formatQuantity(quantity, unit)}</span>
            {/* Stays beside the field: whoever types sees what they replace, also after somebody else has corrected it. */}
            <span>
              {texts.now} <span className="num">{formatPrice(price, unit)}</span>
            </span>
          </p>
        </div>
        <NumberField label={`${texts.price}, ₽/${unitNames[unit]}`} value={value} mistake={mistake} onValue={onValue} onLeave={onLeave} />
      </fieldset>
    </li>
  );
}
