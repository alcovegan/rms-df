import { Info } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';

import { newPartAddress, type StructureKind } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { type Choice, ChoiceField, TextField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { useFieldGrid } from '@/forms/field-grid.ts';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { WhoField } from '@/forms/WhoField.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { cn } from '@/lib/utils.ts';
import type { Choices } from '@/stock/ask-stock.ts';

import { nameOf, type Structure } from './ask-structure.ts';
import { BrandsField } from './BrandsField.tsx';
import {
  findPart,
  findStructureMistakes,
  findTakenName,
  isUnchanged,
  NO_UMBRELLA,
  type SeenPart,
  shownFields,
  shownValues,
  type TypedValues,
  warehouseNameOf,
  WHOLE_GROUP,
} from './entered-structure.ts';
import { KINDS, type StructureField } from './kinds.ts';
import type { StructureForm, StructureFormState } from './structure-form.ts';
import { addNames, choosePlaceholders, describeTaken, fieldMistakes, fieldNames, structureFate, structureFormTexts as texts, structureRefusals } from './texts.ts';

interface StructureFieldsProps {
  readonly kind: StructureKind;
  /** Of the thing that is corrected. Undefined for something new. */
  readonly id: string | undefined;
  readonly form: StructureForm;
  readonly formState: StructureFormState;
  readonly users: Choices['users'];
  readonly structure: Structure;
}

/** Every form without brands has one, two or three fields. */
function countOf({ length }: readonly StructureField[]): 1 | 2 | 3 {
  return length <= 1 ? 1 : length === 2 ? 2 : 3;
}

/** One form for all kinds: `kinds.ts` tells which fields each of them has. */
export function StructureFields({ kind, id, form, formState: { entered, phase }, users, structure }: StructureFieldsProps) {
  const { fields: fieldset, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<StructureField>();
  const part = id === undefined ? undefined : findPart(structure, kind, id);
  const values = shownValues(entered.typed, part);
  const fields = shownFields(kind, id, structure);
  const fieldGrid = useFieldGrid(fields.includes('brandIds') ? 'venue' : countOf(fields));
  const mistakes = findStructureMistakes(fields, values, structure);
  const isUserMissing = !users.some((user) => user.id === entered.userId);
  const isNothingNew = id !== undefined && isUnchanged(entered);
  const hasMistakes = isUserMissing || Object.keys(mistakes).length > 0;

  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  // Said at the field itself, so there is nothing to say above the form.
  const takenField = refusal === 'name_taken' && phase.name === 'editing' ? (phase.field === 'warehouse.name' ? 'warehouseName' : 'name') : undefined;
  const isTaken = takenField !== undefined;
  useEffect(() => {
    if (isTaken) showMistakes();
  }, [isTaken, showMistakes]);
  useEffect(() => {
    if (refusal === 'changed_meanwhile') form.takeAsSeen(structure);
  }, [refusal, form, structure]);

  const send = (): void => {
    if (phase.name !== 'unknown' && (hasMistakes || isNothingNew)) {
      showMistakes();
      return;
    }
    forget();
    void form.send(structure);
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const choose = (change: TypedValues): void => form.choose(change, structure);
  const mistakeOf = (field: StructureField): string | undefined => {
    if (field === takenField) {
      return describeTaken(field === 'name' ? findTakenName(structure[KINDS[kind].list], values.name, id) : findTakenName(structure.warehouses, warehouseNameOf(values), undefined));
    }
    const problem = mistakes[field];
    const isTyped = field === 'warehouseName' || (field === 'name' || field === 'address' ? values[field].trim() !== '' : false);
    return problem && (isChecked || (isLeft(field) && isTyped)) ? fieldMistakes[field][problem] : undefined;
  };
  const textField = (field: 'name' | 'address' | 'warehouseName', value: string): ReactNode => (
    <TextField key={field} label={fieldNames[field]} value={value} mistake={mistakeOf(field)} onValue={(text) => choose({ [field]: text })} onLeave={leave(field)} />
  );
  const choiceField = (field: 'cityId' | 'venueId' | 'legalEntityId', choices: readonly Choice[], missing: StructureKind): ReactNode => (
    <div key={field} className="flex min-w-0 flex-col">
      <ChoiceField
        label={fieldNames[field]}
        value={values[field]}
        choices={choices}
        placeholder={choosePlaceholders[field]}
        goneText={texts.goneFromList}
        mistake={mistakeOf(field)}
        onValue={(chosen) => choose({ [field]: chosen })}
      />
      <AddLink kind={missing} />
    </div>
  );

  const renderField = (field: StructureField): ReactNode => {
    switch (field) {
      case 'name':
      case 'address':
        return textField(field, values[field]);
      case 'warehouseName':
        return textField(field, warehouseNameOf(values));
      case 'cityId':
        return choiceField(field, structure.cities, 'city');
      case 'venueId':
        return choiceField(field, [{ id: WHOLE_GROUP, name: texts.wholeGroup }, ...structure.venues], 'venue');
      case 'legalEntityId':
        return choiceField(field, structure.legalEntities, 'legal-entity');
      case 'umbrellaBrandId':
        return (
          <div key={field} className="flex min-w-0 flex-col gap-1.5">
            <ChoiceField
              label={fieldNames[field]}
              value={values.umbrellaBrandId}
              choices={[{ id: NO_UMBRELLA, name: texts.noUmbrella }, ...structure.brands.filter((brand) => brand.umbrellaBrandId === null && brand.id !== id)]}
              goneText={nameOf(structure.brands, values.umbrellaBrandId) ?? texts.goneFromList}
              onValue={(umbrellaBrandId) => choose({ umbrellaBrandId })}
            />
            <p className="px-1 text-sm text-pretty text-muted-foreground">{texts.umbrellaHint}</p>
          </div>
        );
      case 'brandIds':
        return (
          <div key={field} className="flex min-w-0 flex-col md:col-span-full">
            <BrandsField brands={structure.brands} chosen={values.brandIds} mistake={mistakeOf(field)} onChosen={(brandIds) => choose({ brandIds })} />
            <AddLink kind="brand" />
          </div>
        );
    }
  };

  return (
    <>
      <PhaseNotice phase={isTaken ? { name: 'editing' } : phase} fate={structureFate} refusals={structureRefusals} onClear={clear}>
        {refusal === 'changed_meanwhile' && part && <CurrentPart part={part} structure={structure} />}
      </PhaseNotice>
      <fieldset ref={fieldset} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className={cn('grid items-start gap-4 p-4 shadow-card ring-0 sm:p-5', fieldGrid)}>
          <WhoField label={texts.user} value={entered.userId} users={users} isMissing={isChecked && isUserMissing} onValue={form.chooseUser} />
          {fields.map(renderField)}
        </Card>
      </fieldset>
      {id !== undefined && kind === 'venue' && <InfoCard Icon={Info}>{texts.venueStays}</InfoCard>}
      <ActionBar warning={isChecked ? (hasMistakes || isTaken ? texts.mistakes : isNothingNew ? texts.unchanged : undefined) : undefined}>
        <MainButton phase={phase} name={id === undefined ? texts.add : texts.correct} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

/** For something that is not in the list. The draft waits until the person comes back. */
function AddLink({ kind }: { readonly kind: StructureKind }) {
  return (
    <AppLink href={newPartAddress(kind)} className="inline-flex min-h-11 items-center self-start px-1 text-[15px] font-medium underline underline-offset-4">
      {addNames[kind]}
    </AppLink>
  );
}

/** How it is now, after somebody else has corrected it. */
function CurrentPart({ part: { name, address, cityId, umbrellaBrandId }, structure }: { readonly part: SeenPart; readonly structure: Structure }) {
  const umbrella = nameOf(structure.brands, umbrellaBrandId);
  return (
    <p className="mt-2 font-medium wrap-anywhere">
      {texts.now} «{name}»{[nameOf(structure.cities, cityId), address].filter(Boolean).map((text) => `, ${text}`)}
      {umbrella !== undefined && `, ${fieldNames.umbrellaBrandId.toLowerCase()} «${umbrella}»`}
    </p>
  );
}
