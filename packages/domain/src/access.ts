/** Parts of the system with an access of their own, in the order of section 5 of the product description. */
export const SECTIONS = {
  menu: 'Меню, фото, описания',
  sale_prices: 'Цены продажи',
  recipes: 'Рецептуры',
  suppliers: 'Поставщики и договорные цены',
  purchase_orders: 'Заказы поставщикам',
  goods_receipts: 'Приёмка и покупки',
  stock: 'Склад: списания, перемещения, инвентаризация',
  sales_and_shifts: 'Продажи и смены',
  cost: 'Себестоимость и фудкост',
  employees_and_roles: 'Сотрудники и выдача ролей',
  period_closing: 'Закрытие месяца и выгрузки',
  group_structure: 'Структура группы и настройка ролей',
  /** Technical, not one of the 12 of the product: whether the system itself works. Never shown where roles are set up. */
  system: 'Система',
} as const;

export type Section = keyof typeof SECTIONS;

/** They have a limit in numbers: up to it a person decides alone. */
export type SectionWithLimit = 'sale_prices' | 'purchase_orders';
const SECTIONS_WITH_LIMIT: readonly string[] = ['sale_prices', 'purchase_orders'] satisfies SectionWithLimit[];

const LEVELS: readonly string[] = ['sees', 'proposes', 'decides'] satisfies Level[];
const LEVEL_WITH_LIMIT = 'decides_within';
type Level = 'sees' | 'proposes' | 'decides';

/** What a person needs to be allowed to do something: the level in the section, or a higher one. */
export type AccessDeclaration =
  | { readonly section: Section; readonly level: Level }
  | { readonly section: SectionWithLimit; readonly level: typeof LEVEL_WITH_LIMIT };

/** Tells what is wrong with a declaration, or nothing if it is right. */
export function findAccessProblem(declaration: unknown): string | undefined {
  if (typeof declaration !== 'object' || declaration === null) return 'no access is declared';
  const section: unknown = 'section' in declaration ? declaration.section : undefined;
  const level: unknown = 'level' in declaration ? declaration.level : undefined;
  if (typeof section !== 'string' || !Object.hasOwn(SECTIONS, section)) return `unknown section ${JSON.stringify(section)}`;
  if (typeof level !== 'string') return 'no level is declared';
  if (LEVELS.includes(level)) return undefined;
  if (level !== LEVEL_WITH_LIMIT) return `unknown level "${level}"`;
  return SECTIONS_WITH_LIMIT.includes(section) ? undefined : `section "${section}" has no level "${level}"`;
}
