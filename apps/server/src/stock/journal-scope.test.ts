import type { GroupSection } from '@rms/domain';
import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { AUDIT_ACTIONS, auditLog, type AuditedRole } from '../database/schema.ts';
import type { View } from '../users/identify-user.ts';
import { entriesSeenBy, leaveOutForeign } from './journal-scope.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });
const questionOf = (view: View) => database.select({ id: auditLog.id }).from(auditLog).where(entriesSeenBy(view)).toSQL();
const RIVER: View['scope'] = new Set(['river']);
/** Which sections are seen, in the words of before ticket 20 and of after it. */
const seeing = (isSeen: (section: GroupSection) => boolean) => ({ sees: isSeen, seenIn: (section: GroupSection): View['scope'] => (isSeen(section) ? RIVER : new Set()), levelAt: () => 'none' as const });
const view = (changes: object): View => ({ userId: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', isOwner: false, scope: RIVER, ...seeing(() => true), ...changes });

test('an owner is asked no questions', () => {
  expect(questionOf(view({ isOwner: true, scope: 'group' })).sql).not.toContain('where');
});

test('every action has a rule: whoever sees all sections can see each of them', () => {
  expect(new Set(questionOf(view({})).params.filter((one) => AUDIT_ACTIONS.some((action) => action === one)))).toEqual(new Set(AUDIT_ACTIONS));
});

test('without a section its entries are not asked for', () => {
  const { params } = questionOf(view(seeing((section) => section === 'stock')));
  expect(params).toContain('shortage_reviewed');
  for (const action of ['purchase_order_recorded', 'price_rise_reviewed', 'role_changed', 'recipe_recorded']) expect(params).not.toContain(action);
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
