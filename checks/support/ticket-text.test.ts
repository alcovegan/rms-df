import { expect, test } from 'vitest';

import { hasOnlyProgressEdits, isResolved } from './ticket-text.ts';

const TICKET = `# 07: Приёмка

**Status:** ready-for-agent

- [ ] Первый критерий
- [ ] Второй критерий
`;

test('reads the status, bold or not', () => {
  expect(isResolved(TICKET)).toBe(false);
  expect(isResolved('**Status:** resolved\n')).toBe(true);
  expect(isResolved('Status: resolved\n')).toBe(true);
  expect(isResolved('**Status:** not resolved\n')).toBe(false);
  expect(isResolved('no status at all\n')).toBe(false);
});

test('marks and the status are progress', () => {
  const edited = TICKET.replaceAll('[ ]', '[x]').replace('ready-for-agent', 'resolved');

  expect(hasOnlyProgressEdits(TICKET, edited)).toBe(true);
});

test.each([
  ['a criterion', TICKET.replace('Первый критерий', 'Критерий попроще')],
  ['a removed line', TICKET.replace('- [ ] Второй критерий\n', '')],
  ['words after the status', TICKET.replace('ready-for-agent', 'resolved, второй критерий не нужен')],
  ['brackets outside of the list', `${TICKET}[x]\n`],
])('%s is not progress', (_what, edited) => {
  expect(hasOnlyProgressEdits(TICKET, edited)).toBe(false);
});
