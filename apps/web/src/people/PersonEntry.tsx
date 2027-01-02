import { formatPhone } from '@rms/domain';

import type { JournalEntry } from '@/journal/ask-journal.ts';

import { describeRoleChange } from './role-words.ts';
import { describePersonChange, personEntryTexts as texts } from './texts.ts';

type EntryOfPerson = Extract<JournalEntry, { readonly action: 'user_added' | 'user_changed' | 'role_changed' | 'invitation_given' | 'password_set' }>;

/** Below the author: whom it is about, if that is not said on the other side, and whether it was done on the server. */
export function AboutPerson({ entry }: { readonly entry: EntryOfPerson }) {
  return (
    <>
      {entry.action === 'user_changed' && (
        <p className="wrap-anywhere">
          {texts.employee} {entry.name}
        </p>
      )}
      {'byCommand' in entry && entry.byCommand && <p>{texts.byCommand}</p>}
    </>
  );
}

const LINE = 'text-base leading-snug text-pretty wrap-anywhere';

/** What an entry of the journal says about a person. Nothing for every other entry. */
export function PersonEntry({ entry }: { readonly entry: JournalEntry }) {
  switch (entry.action) {
    case 'user_added':
      return (
        <>
          <p className={`${LINE} font-medium`}>
            {texts.added} {entry.name}
          </p>
          <p className="text-[15px] wrap-anywhere">
            {entry.position}, <span className="num">{formatPhone(entry.phone)}</span>
          </p>
        </>
      );
    case 'user_changed':
      return entry.changes.map((change) => (
        <p key={change.field} className={LINE}>
          {describePersonChange(change)}
        </p>
      ));
    case 'role_changed': {
      const { change, before } = describeRoleChange(entry.name, entry.earlier, entry.now);
      return (
        <>
          <p className={`${LINE} font-medium`}>{change}</p>
          {before !== undefined && <p className="text-[15px] wrap-anywhere">{before}</p>}
        </>
      );
    }
    case 'invitation_given':
      return (
        <p className={`${LINE} font-medium`}>
          {texts.invited} {entry.name}
        </p>
      );
    case 'password_set':
      return <p className={LINE}>{texts.passwordSet}</p>;
    default:
      return undefined;
  }
}
