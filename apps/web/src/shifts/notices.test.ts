import { expect, test } from 'vitest';

import type { ExchangeReport } from './ask-shifts.ts';
import { chooseEmptyText, describeNextAttempt, describeUpdate } from './notices.ts';
import { emptyTexts, problemTexts } from './texts.ts';
import { PROBLEMS } from './problems.ts';

const NOW = new Date('2026-12-24T15:00:00');
const at = (time: string) => new Date(`2026-12-24T${time}`).toISOString();
const report = (changes: Partial<ExchangeReport>): ExchangeReport => ({
  state: 'ok',
  lastSuccessAt: at('14:58:00'),
  nextAttemptAt: at('15:03:00'),
  ...changes,
});

test('a person learns when RMS tries again', () => {
  expect(describeNextAttempt(report({}), NOW)).toBe('RMS попробует снова в 15:03.');
});

test.each([at('14:59:59'), null])('an attempt that should have begun is going on now: %s', (nextAttemptAt) => {
  expect(describeNextAttempt(report({ nextAttemptAt }), NOW)).toBe('RMS пробует снова прямо сейчас.');
});

test('a person learns how old the shifts are', () => {
  expect(describeUpdate(report({}), NOW)).toBe('Данные кассы на 14:58');
  expect(describeUpdate(report({ lastSuccessAt: null }), NOW)).toBeUndefined();
});

test('shifts that could not be written do not wait for the till', () => {
  expect(problemTexts.not_saved.explanation).toMatch(/касс/i);
  expect(emptyTexts.notSaved.explanation).not.toMatch(/касса ответит/);
});

test.each<[string, Partial<ExchangeReport>, keyof typeof emptyTexts]>([
  ['the first attempt is going on', { state: 'waiting', nextAttemptAt: null }, 'waiting'],
  ['the first attempt could not even begin', { state: 'waiting' }, 'postponed'],
  ['the till has no shifts', { state: 'ok' }, 'ok'],
  ['the till does not answer', { state: 'till_unavailable' }, 'trouble'],
  ['the shifts could not be written', { state: 'not_saved' }, 'notSaved'],
])('why there are no shifts: %s', (_what, changes, text) => {
  expect(chooseEmptyText(report(changes))).toBe(text);
});

test('every problem says what has happened and what to do', () => {
  const advice = /[а-яё]+(йте|ите|ьте)(?![а-яё])/i;

  for (const problem of PROBLEMS) {
    expect(problemTexts[problem].heading).not.toBe('');
    expect(problemTexts[problem].explanation).toMatch(advice);
  }
});
