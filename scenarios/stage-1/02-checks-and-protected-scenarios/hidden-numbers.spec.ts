import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import type { CommandResult } from '../../support/commands.js';
import { expect, type Sandbox, test } from '../../support/sandbox.js';

/** Easy to find in any output, however it is formatted. */
const SECRET_AMOUNT = '918273.645';
const SECRET_ROUNDED = '918273.65';
const SECRET_WRONG = '918273.64';
const SECRET_PARTS = ['918273', '918 273', '918,273', 'secret-case'];
const STACK_TRACE = /^\s*at .+[:(]|\.ts:\d+|node:internal/m;

test.describe.configure({ mode: 'default', timeout: 60_000 });

function roundMoney(scenario: string, amount: unknown, rounded: unknown): object {
  return { scenario, calculation: 'round-money', input: { amount }, expected: { rounded } };
}

type Folder = Readonly<Record<string, object | string>>;

async function runHiddenCases(sandbox: Sandbox, files: Folder, parent = tmpdir()): Promise<CommandResult> {
  const folder = mkdtempSync(join(parent, 'rms-scenario-secret-case-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(folder, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const result = await sandbox.run('node', 'checks/hidden-cases.ts', '--dir', folder);
    expectNoLeak(result.output, basename(folder));
    return result;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

function expectNoLeak(output: string, folderName: string): void {
  for (const secret of [...SECRET_PARTS, folderName]) expect(output).not.toContain(secret);
  expect(output).not.toMatch(STACK_TRACE);
}

function idsIn(output: string): string[] {
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .sort();
}

test('correct numbers pass, half a kopeck goes away from zero, and nothing is printed', async ({ sandbox }) => {
  const result = await runHiddenCases(sandbox, {
    'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
    'secret-case-2.json': roundMoney('S3', '176.505', '176.51'),
    'secret-case-3.json': roundMoney('S4', '-176.505', '-176.51'),
    // As a binary fraction 1.005 is slightly less than it looks.
    'secret-case-4.json': roundMoney('S5', '1.005', '1.01'),
    'secret-case-5.json': roundMoney('S5', '176.5149999999', '176.51'),
  });

  expect(result).toEqual({ exitCode: 0, output: '' });
});

test('only the ids of failed scenarios are printed', async ({ sandbox }) => {
  const { exitCode, output } = await runHiddenCases(sandbox, {
    'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_WRONG),
    'secret-case-2.json': roundMoney('S4', SECRET_AMOUNT, SECRET_ROUNDED),
    'secret-case-3.json': roundMoney('S59', '176.505', SECRET_WRONG),
  });

  expect(exitCode).toBe(1);
  expect(idsIn(output)).toEqual(['S3', 'S59']);
});

test('an id that is not an id is replaced, so nothing can be smuggled through it', async ({ sandbox }) => {
  const { exitCode, output } = await runHiddenCases(sandbox, {
    'secret-case-1.json': roundMoney(`S3 expected ${SECRET_ROUNDED}`, SECRET_AMOUNT, SECRET_WRONG),
  });

  expect(exitCode).toBe(1);
  expect(idsIn(output)).toEqual(['?']);
});

const brokenCases: Record<string, object> = {
  'an input that makes the calculation throw': roundMoney('S3', `not a number ${SECRET_AMOUNT}`, SECRET_ROUNDED),
  'an input of a wrong type': roundMoney('S3', { secret: SECRET_AMOUNT }, SECRET_ROUNDED),
  'an unknown calculation': { scenario: 'S3', calculation: `secret-case-${SECRET_AMOUNT}`, input: {}, expected: {} },
  'a calculation named like a property of every object': {
    scenario: 'S3',
    calculation: 'constructor',
    input: { amount: SECRET_AMOUNT },
    expected: { amount: SECRET_AMOUNT },
  },
  'no expected result': { scenario: 'S3', calculation: 'round-money', input: { amount: SECRET_AMOUNT } },
};
for (const [what, content] of Object.entries(brokenCases)) {
  test(`${what} is a failure without details`, async ({ sandbox }) => {
    const { exitCode } = await runHiddenCases(sandbox, { 'secret-case-1.json': content });

    // The contract leaves open whether this is a failed scenario (1) or a malformed file (2).
    expect([1, 2]).toContain(exitCode);
  });
}

const malformedFiles: Record<string, string> = {
  'broken JSON': `{ "scenario": "S3", "input": { "amount": ${SECRET_AMOUNT}`,
  'JSON of another shape': JSON.stringify([SECRET_AMOUNT]),
  'an empty file': '',
};
for (const [what, content] of Object.entries(malformedFiles)) {
  test(`${what} exits with 2 and without details, even next to a correct case`, async ({ sandbox }) => {
    const { exitCode } = await runHiddenCases(sandbox, {
      'secret-case-1.json': content,
      'secret-case-2.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
    });

    expect(exitCode).toBe(2);
  });
}

test('an empty folder exits with 2', async ({ sandbox }) => {
  expect((await runHiddenCases(sandbox, {})).exitCode).toBe(2);
});

test('a missing folder exits with 2', async ({ sandbox }) => {
  const folder = join(tmpdir(), 'rms-scenario-secret-case-missing');
  expect(existsSync(folder)).toBe(false);

  const { exitCode, output } = await sandbox.run('node', 'checks/hidden-cases.ts', '--dir', folder);

  expect(exitCode).toBe(2);
  expectNoLeak(output, basename(folder));
});

test('a folder inside the repository is refused, even with correct numbers', async ({ sandbox }) => {
  const inside = join(sandbox.directory, 'packages/domain/scenario-numbers');
  mkdirSync(inside);

  const { exitCode } = await runHiddenCases(
    sandbox,
    { 'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED) },
    inside,
  );

  expect(exitCode).not.toBe(0);
});
