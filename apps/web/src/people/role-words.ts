import { type GivenRole, type Role, ROLES } from '@rms/domain';

import { roleTexts as texts } from './texts.ts';

/** A role and the places where it works, by name. Places that somebody else may not see are not among them. */
export interface PlacedRole {
  readonly role: Role;
  readonly wholeGroup: boolean;
  readonly placeNames: readonly string[];
}

interface Named {
  readonly name: string;
}

export function toPlacedRole({ role, wholeGroup, cities, venues }: { readonly role: Role; readonly wholeGroup: boolean; readonly cities: readonly Named[]; readonly venues: readonly Named[] }): PlacedRole {
  return { role, wholeGroup, placeNames: [...cities, ...venues].map(({ name }) => name) };
}

/** «роль «Управляющий», Лесногорье» */
export function describeRole({ role, wholeGroup, placeNames }: PlacedRole): string {
  return [`${texts.role} «${ROLES[role]}»`, ...(wholeGroup ? [texts.everywhere] : placeNames)].join(', ');
}

/** The same at the beginning of a line. */
export function describeRoleAlone(role: PlacedRole | null): string {
  if (!role) return texts.noRole;
  const text = describeRole(role);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** In the journal: «Глеб Воронцов: роль «Управляющий», Лесногорье», or that it was taken. */
export function describeRoleChange(name: string, earlier: PlacedRole | null, now: PlacedRole | null): { readonly change: string; readonly before: string } {
  return {
    change: `${name}: ${now ? describeRole(now) : texts.taken}`,
    before: earlier ? `${texts.before} ${describeRole(earlier)}` : texts.hadNone,
  };
}

/** What a role is for, in one line. */
export function describePurpose(role: GivenRole | undefined): string {
  return role ? texts.purposes[role] : texts.purposeOfNone;
}
