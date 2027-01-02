import { formatPhone, readPhone } from '@rms/domain';
import { useEffect } from 'react';

import { PhoneField, TextField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { fieldGrids } from '@/forms/field-grid.ts';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { cn } from '@/lib/utils.ts';

import { type Employee, toSeenPerson } from './ask-employees.ts';
import { findPersonMistakes, isPersonUnchanged, type PersonField, shownPerson, type TypedPerson } from './entered-person.ts';
import type { PersonForm, PersonFormState } from './person-form.ts';
import { describeRoleAlone, toPlacedRole } from './role-words.ts';
import { RoleFields } from './RoleFields.tsx';
import { describePhoneTaken, employeesTexts, personFate, personFormTexts as texts, personMistakes, personRefusals } from './texts.ts';

interface PersonFieldsProps {
  /** Of the person who is corrected. Undefined for somebody new. */
  readonly id: string | undefined;
  readonly form: PersonForm;
  readonly formState: PersonFormState;
  /** Whoever is corrected, as they are now. */
  readonly employee: Employee | undefined;
  readonly users: readonly Employee[];
  readonly onSend: () => void;
}

export function PersonFields({ id, form, formState: { entered, phase }, employee, users, onSend }: PersonFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<PersonField>();
  const shown = employee && toSeenPerson(employee);
  const values = shownPerson(entered.typed, shown);
  const isOwner = employee?.isOwner ?? false;
  const mistakes = findPersonMistakes(values);
  const hasMistakes = Object.keys(mistakes).length > 0;
  const isNothingNew = id !== undefined && isPersonUnchanged(entered);

  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  // Said at the field itself, so there is nothing to say above the form.
  const isTaken = refusal === 'phone_taken';
  useEffect(() => {
    if (isTaken) showMistakes();
  }, [isTaken, showMistakes]);
  useEffect(() => {
    if (refusal === 'changed_meanwhile' && employee) form.takeAsSeen(toSeenPerson(employee));
  }, [refusal, form, employee]);

  const send = (): void => {
    if (phase.name !== 'unknown' && (hasMistakes || isNothingNew)) {
      showMistakes();
      return;
    }
    forget();
    onSend();
  };
  const clear = (): void => {
    forget();
    form.clear();
  };
  const type = (change: TypedPerson): void => form.type(change, shown);
  const mistakeOf = (field: PersonField): string | undefined => {
    if (field === 'phone' && isTaken) {
      const phone = readPhone(values.phone);
      return describePhoneTaken(users.find((one) => one.id !== id && one.phone === phone)?.name);
    }
    const problem = mistakes[field];
    return problem && (isChecked || (isLeft(field) && values[field].trim() !== '')) ? personMistakes[field][problem] : undefined;
  };

  return (
    <>
      <PhaseNotice phase={isTaken ? { name: 'editing' } : phase} fate={personFate} refusals={personRefusals} onClear={clear}>
        {refusal === 'changed_meanwhile' && employee && (
          <p className="mt-2 font-medium wrap-anywhere">
            {texts.now} «{employee.name}», {employee.position}, {employee.phone === null ? employeesTexts.noPhone.toLowerCase() : formatPhone(employee.phone)}. {describeRoleAlone(employee.role && toPlacedRole(employee.role))}
          </p>
        )}
      </PhaseNotice>
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className={cn('grid items-start gap-4 p-4 shadow-card ring-0 sm:p-5', fieldGrids.three)}>
          <TextField label={texts.name} value={values.name} mistake={mistakeOf('name')} onValue={(name) => type({ name })} onLeave={leave('name')} />
          <TextField label={texts.position} value={values.position} mistake={mistakeOf('position')} onValue={(position) => type({ position })} onLeave={leave('position')} />
          <div className="flex min-w-0 flex-col gap-1.5">
            <PhoneField label={texts.phone} value={values.phone} mistake={mistakeOf('phone')} onValue={(phone) => type({ phone })} onLeave={leave('phone')} />
            <p className="px-1 text-sm text-pretty text-muted-foreground">{texts.phoneHint}</p>
          </div>
        </Card>
        {isOwner ? (
          <Card className="gap-1 p-4 shadow-card ring-0 sm:p-5">
            <p className="px-1 text-sm text-muted-foreground">{texts.role}</p>
            <p className="px-1 text-base">{texts.isOwner}</p>
          </Card>
        ) : (
          <RoleFields role={values.role ?? null} isNowhere={isChecked && mistakes.place !== undefined} onRole={(role) => type({ role })} />
        )}
      </fieldset>
      <ActionBar warning={isChecked ? (hasMistakes || isTaken ? texts.mistakes : isNothingNew ? texts.unchanged : undefined) : undefined}>
        <MainButton phase={phase} name={id === undefined ? texts.add : texts.correct} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}
