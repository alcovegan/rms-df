import { type GivenRole, type Role, ROLES } from '@rms/domain';

import { roleTexts as texts } from './texts.ts';

/** A role and the places where it works, by name. Places that somebody else may not see are not among them. */
export interface RoleInWords {
  readonly role: Role;
  readonly wholeGroup: boolean;
  readonly placeNames: readonly string[];
}

interface Named {
  readonly name: string;
}

export function toRoleInWords({ role, wholeGroup, cities, venues }: { readonly role: Role; readonly wholeGroup: boolean; readonly cities: readonly Named[]; readonly venues: readonly Named[] }): RoleInWords {
  return { role, wholeGroup, placeNames: [...cities, ...venues].map(({ name }) => name) };
}

/** «роль «Управляющий», Лесногорье» */
export function describeRole({ role, wholeGroup, placeNames }: RoleInWords): string {
  return [`${texts.role} «${ROLES[role]}»`, ...(wholeGroup ? [texts.everywhere] : placeNames)].join(', ');
}

/** The same of everything that somebody has, each at the beginning of a line. One line also without any. */
export function describeRoles(roles: readonly Parameters<typeof toRoleInWords>[0][]): string[] {
  if (roles.length === 0) return [texts.noRole];
  return roles.map((role) => {
    const text = describeRole(toRoleInWords(role));
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  });
}

/**
 * In the journal, about one role: «Нина Ершова: роль «Закупщик», Лесногорье», or that it was taken. `before`: where it had worked until
 * then. Undefined if the person did not have it, or nowhere where the reader may know of it.
 */
export function describeRoleChange(name: string, earlier: RoleInWords | null, now: RoleInWords | null): { readonly change: string; readonly before: string | undefined } {
  const taken = earlier ? `${texts.role} «${ROLES[earlier.role]}» ${texts.taken}` : texts.taken;
  return {
    change: `${name}: ${now ? describeRole(now) : taken}`,
    before: earlier ? `${texts.before} ${describeRole(earlier)}` : undefined,
  };
}

/** What a role is for, in one line. */
export function describePurpose(role: GivenRole): string {
  return texts.purposes[role];
}
