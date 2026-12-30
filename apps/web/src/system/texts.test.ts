import { expect, test } from 'vitest';

import { stateTexts, textOf } from './texts.ts';

test('a server that has a version updates itself: a person only has to wait', () => {
  const { heading, explanation } = textOf('server-down', true);

  expect(heading).toBe('Сервер не отвечает');
  expect(explanation).toMatch(/новая версия/);
  expect(explanation).not.toContain('pnpm dev');
});

test('without a version it is the one of a developer', () => {
  expect(textOf('server-down', false)).toBe(stateTexts['server-down']);
});

test.each(['loading', 'working', 'database-down'] as const)('the version changes nothing about "%s"', (state) => {
  expect(textOf(state, true)).toBe(stateTexts[state]);
});
