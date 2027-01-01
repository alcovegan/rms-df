import { ChoiceField } from '@/components/fields.tsx';
import { usePerson } from '@/session/use-session.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { describePeople } from '@/stock/people.ts';

import { sendingTexts, userMistake } from './texts.ts';

interface WhoFieldProps {
  readonly label: string;
  readonly value: string;
  readonly users: Choices['users'];
  readonly isMissing: boolean;
  readonly mistake?: string;
  readonly onValue: (userId: string) => void;
}

/**
 * TEMPORARY, ticket 18, step C: goes together with everything that only this field needs. Until signing in is demanded, whoever is
 * not signed in says here who they are. Everybody else is not asked.
 */
export function WhoField({ label, value, users, isMissing, mistake = userMistake, onValue }: WhoFieldProps) {
  if (usePerson()) return undefined;
  return (
    <ChoiceField
      label={label}
      value={value}
      choices={describePeople(users)}
      placeholder={sendingTexts.chooseUser}
      goneText={sendingTexts.goneFromList}
      mistake={isMissing ? mistake : undefined}
      onValue={onValue}
    />
  );
}
