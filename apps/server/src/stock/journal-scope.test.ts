import type { GroupSection, Scope } from '@rms/domain';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { AUDIT_ACTIONS, auditLog, type AuditedRole } from '../database/schema.ts';
import type { View } from '../users/identify-user.ts';
import { entriesSeenBy, leaveOutForeign } from './journal-scope.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });
const questionOf = (view: View) => database.select({ id: auditLog.id }).from(auditLog).where(entriesSeenBy(view)).toSQL();
const RIVER: Scope = new Set(['river']);
const view = (changes: Partial<View>): View => ({ userId: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', isOwner: false, scope: RIVER, seenIn: () => RIVER, levelAt: () => 'none', ...changes });
/** Whoever sees only these sections, each in its own places. */
const seeing = (places: Partial<Record<GroupSection, Scope>>) => view({ seenIn: (section) => places[section] ?? new Set() });

test('an owner is asked no questions', () => {
  expect(questionOf(view({ isOwner: true, seenIn: () => 'group' })).sql).not.toContain('where');
});

test('every action has a rule: whoever sees all sections can see each of them', () => {
  expect(new Set(questionOf(view({})).params.filter((one) => AUDIT_ACTIONS.some((action) => action === one)))).toEqual(new Set(AUDIT_ACTIONS));
});

test('without a section its entries are not asked for', () => {
  const { params } = questionOf(seeing({ stock: RIVER }));
  expect(params).toContain('shortage_reviewed');
  for (const action of ['purchase_order_recorded', 'price_rise_reviewed', 'role_changed', 'recipe_recorded']) expect(params).not.toContain(action);
});

test('every kind is looked for where its own section is seen: receipts of a buyer and the rest of a manager are never mixed', () => {
  const [station, forest]: [Scope, Scope] = [new Set(['station']), new Set(['forest'])];
  const { sql, params } = questionOf(seeing({ stock: station, goods_receipts: forest, purchase_orders: new Set(['yard']) }));
  // The first list of venues behind it. Paths into the content are lists too.
  const placeAfter = (param: unknown) => params.slice(params.indexOf(param)).find((one) => Array.isArray(one) && ['station', 'forest', 'yard'].includes(String(one[0])));
  expect(placeAfter('goods_receipt')).toEqual(['forest']);
  expect(placeAfter('stocktake')).toEqual(['station']);
  expect(placeAfter('purchase_order_recorded')).toEqual(['yard']);
  expect(placeAfter('shortage_reviewed')).toEqual(['station']);
  expect(placeAfter('price_rise_reviewed')).toEqual(['forest']);
  expect(sql).not.toContain('true');
});

test('with roles for the whole group nobody looks where a document belongs', () => {
  const { sql } = questionOf(seeing({ stock: 'group', goods_receipts: 'group' }));
  expect(sql).not.toMatch(/documents|document_versions/);
});

const OWN = { cityIds: new Set(['yar']), venueIds: new Set(['river']), warehouseIds: new Set(['ours']), foreignItems: new Set(['review/oil']) };
const entry = (content: object) => ({ content: content as (typeof auditLog.$inferSelect)['content'] });

test.each(['shortageReviewId', 'priceRiseReviewId'])('of a review (%s) only the lines of own warehouses stay, and one of which nobody knows the warehouse goes', (field) => {
  const line = (stockItemId: string, warehouseId?: string) => ({ stockItemId, name: stockItemId, ...(warehouseId && { warehouseId }) });
  const lines = [line('egg', 'ours'), line('egg', 'theirs'), line('oil'), line('salt')];
  expect(leaveOutForeign(entry({ [field]: 'review', lines }), OWN).content.lines).toEqual([lines[0], lines[3]]);
});

test('of a role only the own places stay, each with its name', () => {
  const role: AuditedRole = { role: 'manager', wholeGroup: false, cityIds: ['forest', 'yar'], cityNames: ['Лесногорье', 'Верхний Яр'], venueIds: ['lake', 'river'], venueNames: ['Кофе у окна на Озёрной', 'Самовар на Заречной'] };
  const { content } = leaveOutForeign(entry({ userId: 'daria', name: 'Дарья', earlier: role, now: null, lines: [] }), OWN);
  expect(content).toMatchObject({ earlier: { role: 'manager', cityIds: ['yar'], cityNames: ['Верхний Яр'], venueIds: ['river'], venueNames: ['Самовар на Заречной'] }, now: null });
  expect(JSON.stringify(content)).not.toMatch(/Лесногорье|Озёрной/);
});

test.each([
  ['cities and venues of others', { cityIds: ['forest'], cityNames: ['Лесногорье'], venueIds: ['lake'], venueNames: ['Кофе у окна на Озёрной'] }, { earlier: null }],
  ['the whole group', { wholeGroup: true }, { earlier: { role: 'buyer', wholeGroup: true } }],
])('a role that works in %s is told of only if it works in an own venue too', (_where, places, shown) => {
  const role = { role: 'buyer', wholeGroup: false, cityIds: [], cityNames: [], venueIds: [], venueNames: [], ...places };
  const now = { ...role, wholeGroup: false, cityIds: ['yar'], cityNames: ['Верхний Яр'] };
  const { content } = leaveOutForeign(entry({ userId: 'nina', name: 'Нина', earlier: role, now, lines: [] }), OWN);
  expect(content).toMatchObject({ ...shown, now: { cityNames: ['Верхний Яр'] } });
});
