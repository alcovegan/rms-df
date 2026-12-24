import { expect, test } from 'vitest';

import { decideVerdict, type Findings } from './verdict.ts';

const CLEAN: Findings = {
  checksResult: 'success',
  protectedFiles: 'clean',
  offenders: [],
  distrustedBases: [],
  touchedTickets: [],
  waitingCount: 0,
};

test('success needs both the checks and clean protected files', () => {
  expect(decideVerdict(CLEAN)).toEqual({ state: 'success', description: 'Проверки пройдены' });
});

test('names the tickets of the change first and only counts the others', () => {
  const touchedTickets = [
    { name: 'stage-1/03', isResolved: false },
    { name: 'stage-1/02', isResolved: true },
  ];

  const { state, description } = decideVerdict({ ...CLEAN, touchedTickets, waitingCount: 5 });

  expect(state).toBe('success');
  expect(description).toBe(
    'Проверки пройдены. Не закрыт тикет stage-1/03, его сценарии не запускались. Закрыт тикет stage-1/02. Сценарии ждут ещё тикетов: 5',
  );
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
