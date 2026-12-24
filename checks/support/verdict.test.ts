import { expect, test } from 'vitest';

import { decideVerdict, type Findings } from './verdict.ts';

const CLEAN: Findings = {
  checksResult: 'success',
  protectedFiles: 'clean',
  offenders: [],
  distrustedBases: [],
  waitingTickets: [],
};

test('success needs both the checks and clean protected files', () => {
  expect(decideVerdict(CLEAN)).toEqual({ state: 'success', description: 'Все проверки пройдены' });
});

test('names the tickets whose scenarios still wait, each once', () => {
  const { state, description } = decideVerdict({ ...CLEAN, waitingTickets: ['03', '04', '03'] });

  expect(state).toBe('success');
  expect(description).toBe('Проверки пройдены. Сценарии ждут своих тикетов: 03, 04');
});

test('names the first offending file and the number of the others', () => {
  const offenders = ['scenarios/a.spec.ts', 'GLOSSARY.md', 'checks/lint.ts'];

  const { state, description } = decideVerdict({ ...CLEAN, protectedFiles: 'offended', offenders });

  expect(state).toBe('failure');
  expect(description).toContain('scenarios/a.spec.ts');
  expect(description).toContain('ещё 2');
});

test.each(['failure', 'cancelled', 'skipped', 'timed_out', 'neutral', ''])('"%s" is not a success', (checksResult) => {
  expect(decideVerdict({ ...CLEAN, checksResult }).state).toBe('failure');
});

test('protected files that could not be judged are not clean', () => {
  expect(decideVerdict({ ...CLEAN, protectedFiles: 'unknown' }).state).toBe('failure');
});

test('checks from a branch with other rules do not count', () => {
  const { state, description } = decideVerdict({ ...CLEAN, distrustedBases: ['some-branch'] });

  expect(state).toBe('failure');
  expect(description).toContain('some-branch');
});

test('the description fits into the 140 characters of GitHub and has one line', () => {
  const offenders = [`scenarios/${'очень-длинное-имя/'.repeat(20)}a.spec.ts`];

  const { description } = decideVerdict({ ...CLEAN, protectedFiles: 'offended', offenders });

  expect(description.length).toBeLessThanOrEqual(140);
  expect(decideVerdict({ ...CLEAN, distrustedBases: ['a\nb'] }).description).not.toContain('\n');
});
