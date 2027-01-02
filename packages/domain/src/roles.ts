import { type AccessDeclaration, type Section, SECTIONS } from './access.ts';

/** Ready-made roles, in the order of the table in section 5 of the product description. */
export const ROLES = {
  owner: 'Владелец',
  brand_manager: 'Бренд-менеджер',
  chef: 'Шеф-повар',
  purchasing_manager: 'Менеджер по закупкам',
  buyer: 'Закупщик',
  manager: 'Управляющий',
  assistant_manager: 'Помощник управляющего',
  accountant: 'Бухгалтер',
} as const;
export type Role = keyof typeof ROLES;

/** The roles that one person gives to another. An owner is only made by a command on the server. */
export type GivenRole = Exclude<Role, 'owner'>;
export const GIVEN_ROLES = ['brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'] as const satisfies readonly GivenRole[];

/** Each of them includes those before it. */
export const ACCESS_LEVELS = ['none', 'sees', 'proposes', 'decides_within', 'decides'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/** Without the technical one: nobody gets that with a role. */
export type GroupSection = Exclude<Section, 'system'>;
export const GROUP_SECTIONS: readonly GroupSection[] = (Object.keys(SECTIONS) as Section[]).filter((section) => section !== 'system');

const LEVELS: Readonly<Record<Role, Readonly<Record<GroupSection, AccessLevel>>>> = {
  owner: {
    menu: 'decides',
    sale_prices: 'decides',
    recipes: 'decides',
    suppliers: 'decides',
    purchase_orders: 'decides',
    goods_receipts: 'decides',
    stock: 'decides',
    sales_and_shifts: 'decides',
    cost: 'sees',
    employees_and_roles: 'decides',
    period_closing: 'decides',
    group_structure: 'decides',
  },
  brand_manager: {
    menu: 'decides',
    sale_prices: 'decides',
    recipes: 'sees',
    suppliers: 'none',
    purchase_orders: 'none',
    goods_receipts: 'none',
    stock: 'none',
    sales_and_shifts: 'sees',
    cost: 'sees',
    employees_and_roles: 'none',
    period_closing: 'none',
    group_structure: 'none',
  },
  chef: {
    menu: 'proposes',
    sale_prices: 'sees',
    recipes: 'decides',
    suppliers: 'sees',
    purchase_orders: 'none',
    goods_receipts: 'none',
    stock: 'sees',
    sales_and_shifts: 'sees',
    cost: 'sees',
    employees_and_roles: 'none',
    period_closing: 'none',
    group_structure: 'none',
  },
  purchasing_manager: {
    menu: 'sees',
    sale_prices: 'none',
    recipes: 'sees',
    suppliers: 'decides',
    purchase_orders: 'decides',
    goods_receipts: 'sees',
    stock: 'sees',
    sales_and_shifts: 'none',
    cost: 'sees',
    employees_and_roles: 'none',
    period_closing: 'none',
    group_structure: 'none',
  },
  buyer: {
    menu: 'none',
    sale_prices: 'none',
    recipes: 'none',
    suppliers: 'sees',
    purchase_orders: 'none',
    goods_receipts: 'decides',
    stock: 'none',
    sales_and_shifts: 'none',
    cost: 'none',
    employees_and_roles: 'none',
    period_closing: 'none',
    group_structure: 'none',
  },
  manager: {
    menu: 'proposes',
    sale_prices: 'decides_within',
    recipes: 'proposes',
    suppliers: 'sees',
    purchase_orders: 'decides_within',
    goods_receipts: 'decides',
    stock: 'decides',
    sales_and_shifts: 'decides',
    cost: 'sees',
    employees_and_roles: 'decides',
    period_closing: 'none',
    group_structure: 'none',
  },
  assistant_manager: {
    menu: 'proposes',
    sale_prices: 'sees',
    recipes: 'sees',
    suppliers: 'sees',
    purchase_orders: 'proposes',
    goods_receipts: 'decides',
    stock: 'proposes',
    sales_and_shifts: 'sees',
    cost: 'none',
    employees_and_roles: 'sees',
    period_closing: 'none',
    group_structure: 'none',
  },
  accountant: {
    menu: 'none',
    sale_prices: 'sees',
    recipes: 'none',
    suppliers: 'sees',
    purchase_orders: 'sees',
    goods_receipts: 'sees',
    stock: 'sees',
    sales_and_shifts: 'sees',
    cost: 'sees',
    employees_and_roles: 'none',
    period_closing: 'decides',
    group_structure: 'none',
  },
};

export function levelOf(role: Role, section: GroupSection): AccessLevel {
  return LEVELS[role][section];
}

/** Whether a level is enough where another one is needed. */
export function reaches(level: AccessLevel, needed: AccessLevel): boolean {
  return ACCESS_LEVELS.indexOf(level) >= ACCESS_LEVELS.indexOf(needed);
}

/** Where a role works: everywhere, or in these venues and nowhere else. */
export type Scope = 'group' | ReadonlySet<string>;

/** What a person may do (the role) and where (the scope). */
export interface Grant {
  readonly role: Role;
  readonly scope: Scope;
}

/** `place`: a venue, or null for what belongs to no venue. That is only inside of the whole group. */
export type Action = Omit<AccessDeclaration, 'section'> & { readonly section: GroupSection; readonly place: string | null };

export function mayDo({ role, scope }: Grant, { section, level, place }: Action): boolean {
  const isInside = scope === 'group' || (place !== null && scope.has(place));
  return isInside && reaches(levelOf(role, section), level);
}
