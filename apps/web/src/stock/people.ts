import type { Choice } from '@/components/fields.tsx';

import type { Choices } from './ask-stock.ts';

export function describePeople(users: Choices['users']): Choice[] {
  return users.map(({ id, name, position }) => ({ id, name: `${name}, ${position}` }));
}
