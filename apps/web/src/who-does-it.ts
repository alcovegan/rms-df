import type { Opening } from './pages.ts';

/**
 * Said in the place of an advice to somebody who cannot follow it: then it only helps to know whom to ask. Whether the way there is
 * open tells `useOpens`.
 */
export const whoDoesIt = {
  opening: 'Начальный остаток вводит управляющий.',
  receipt: 'Приёмку записывает закупщик или управляющий.',
  cooking: 'Приготовление записывает управляющий.',
  count: 'Товар считает управляющий.',
  order: 'Товар заказывает менеджер по закупкам или управляющий.',
  plan: 'План задаёт владелец.',
} as const;

/** What the whole group has in common. A chef of one city would not understand why a chef has to be asked. */
const doersForGroup = {
  recipe: { closed: 'Рецептуру записывает шеф-повар.', common: 'Рецептуру записывает шеф-повар, чья роль действует на всю группу.' },
  agreedPrice: { closed: 'Договорную цену вносит менеджер по закупкам.', common: 'Договорную цену вносит менеджер по закупкам, чья роль действует на всю группу.' },
} as const;

/** `opening`: of the form for it. Undefined for whoever can do it. */
export function whoDoesForGroup(what: keyof typeof doersForGroup, opening: Opening): string | undefined {
  return opening === 'open' ? undefined : doersForGroup[what][opening];
}
