import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { type CommandResult, lines } from '../../support/commands.js';
import { processesWithEnvironment, sendSignal } from '../../support/processes.js';
import { expect, type Sandbox, test } from '../../support/sandbox.js';
import { sourceFiles } from '../../support/sources.js';

/** Easy to find in any output, however it is formatted. */
const SECRET_AMOUNT = '918273.645';
const SECRET_ROUNDED = '918273.65';
const SECRET_WRONG = '918273.64';
const SECRET_PARTS = ['918273', '918 273', '918,273', 'secret-case'];
const STACK_TRACE = /^\s*at .+[:(]|\.ts:\d+|node:internal/m;

const ID = /^(S\d+|\?)$/;
/** Lets a process that hangs be found and killed, whoever has started it. */
const RUN_VARIABLE = 'RMS_SCENARIO_RUN';

test.describe.configure({ mode: 'default', timeout: 60_000 });

function roundMoney(scenario: string, amount: unknown, rounded: unknown): object {
  return { scenario, calculation: 'round-money', input: { amount }, expected: { rounded } };
}

type Folder = Readonly<Record<string, object | string>>;

async function runHiddenCases(sandbox: Sandbox, files: Folder, parent = tmpdir()): Promise<CommandResult> {
  const run = randomUUID();
  const folder = mkdtempSync(join(parent, 'rms-scenario-secret-case-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const result = await sandbox.runWith({ [RUN_VARIABLE]: run }, 'node', 'checks/hidden-cases.ts', '--dir', folder);
    expectNoLeak(result.output, basename(folder));
    return result;
  } finally {
    for (const { pid } of processesWithEnvironment(RUN_VARIABLE, run)) sendSignal(pid, 'SIGKILL');
    rmSync(folder, { recursive: true });
  }
}

function expectNoLeak(output: string, folderName: string): void {
  for (const secret of [...SECRET_PARTS, folderName]) expect(output).not.toContain(secret);
  expect(output).not.toMatch(STACK_TRACE);
}

function idsIn(output: string): string[] {
  return lines(output).filter((line) => ID.test(line)).toSorted();
}

/** Besides the ids only the number of cases is printed, and no other number. */
function expectOnlyIdsAndCount(output: string, ids: readonly string[], count: number): void {
  expect(idsIn(output)).toEqual(ids);
  const numbers = lines(output)
    .filter((line) => !ID.test(line))
    .flatMap((line) => line.match(/\d+/g) ?? []);
  expect(numbers, `the number of cases is printed: ${output}`).toEqual([String(count)]);
}

test('correct numbers pass, half a kopeck goes away from zero, and only the number of cases is printed', async ({
  sandbox,
}) => {
  const { exitCode, output } = await runHiddenCases(sandbox, {
    'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
    'secret-case-2.json': roundMoney('S3', '176.505', '176.51'),
    'secret-case-3.json': roundMoney('S4', '-176.505', '-176.51'),
    // As a binary fraction 1.005 is slightly less than it looks.
    'secret-case-4.json': roundMoney('S5', '1.005', '1.01'),
    'secret-case-5.json': roundMoney('S5', '176.5149999999', '176.51'),
  });

  expect(exitCode, output).toBe(0);
  expectOnlyIdsAndCount(output, [], 5);
});

test('only the ids of failed scenarios are printed', async ({ sandbox }) => {
  const { exitCode, output } = await runHiddenCases(sandbox, {
    'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_WRONG),
    'secret-case-2.json': roundMoney('S4', SECRET_AMOUNT, SECRET_ROUNDED),
    'secret-case-3.json': roundMoney('S59', '176.505', SECRET_WRONG),
  });

  expect(exitCode).toBe(1);
  expectOnlyIdsAndCount(output, ['S3', 'S59'], 3);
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

const unreadableExtras: Record<string, string> = {
  'a file with another ending': 'secret-case-2.JSON',
  'a file in a folder of its own': 'more/secret-case-2.json',
};
for (const [what, name] of Object.entries(unreadableExtras)) {
  test(`${what} is not passed over in silence`, async ({ sandbox }) => {
    const { exitCode, output } = await runHiddenCases(sandbox, {
      'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
      [name]: roundMoney('S4', SECRET_AMOUNT, SECRET_WRONG),
    });

    expect(exitCode, output).not.toBe(0);
  });
}

test.describe('calculations that do not work', () => {
  const DEADLY_AMOUNT = '31337.005';

  /**
   * Breaks the calculations wherever they are: every source of `packages/domain` gets the text. A calculation has to
   * read its amount with a regular expression sooner or later, `decimal.js` does it too, and there the trap waits.
   */
  function spoilCalculations(sandbox: Sandbox, text: string): void {
    const files = sourceFiles(sandbox.directory, 'packages/domain');
    sandbox.commitToChange(Object.fromEntries(files.map((file) => [file, (current: string) => `${current}\n${text}\n`])));
  }

  const trap = (action: string) => `{
  const realExec = RegExp.prototype.exec;
  RegExp.prototype.exec = function exec(text: string) {
    if (String(text) === '${DEADLY_AMOUNT}') ${action}
    return realExec.call(this, text);
  };
}`;

  test('if no calculation can run, no scenario is blamed', async ({ sandbox }) => {
    spoilCalculations(sandbox, `throw new Error('${SECRET_AMOUNT}');`);

    const { exitCode, output } = await runHiddenCases(sandbox, {
      'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
      'secret-case-2.json': roundMoney('S4', SECRET_AMOUNT, SECRET_ROUNDED),
    });

    expect(exitCode, output).toBe(2);
    expect(idsIn(output)).toEqual([]);
  });

  const deadlyActions: Record<string, string> = { hangs: 'for (;;);', 'ends its process': 'process.exit(0);' };
  for (const [what, action] of Object.entries(deadlyActions)) {
    test(`a calculation that ${what} fails alone, the others are still judged`, async ({ sandbox }) => {
      test.setTimeout(240_000);
      spoilCalculations(sandbox, trap(action));

      const { exitCode, output } = await runHiddenCases(sandbox, {
        'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED),
        'secret-case-2.json': roundMoney('S4', DEADLY_AMOUNT, '31337.01'),
        'secret-case-3.json': roundMoney('S5', SECRET_AMOUNT, SECRET_ROUNDED),
        'secret-case-4.json': roundMoney('S59', SECRET_AMOUNT, SECRET_WRONG),
      });

      expect(exitCode, output).toBe(1);
      expectOnlyIdsAndCount(output, ['S4', 'S59'], 4);
    });
  }
});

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

test('a folder inside another git working tree is refused: it could be committed there', async ({ sandbox }) => {
  const otherRepository = mkdtempSync(join(tmpdir(), 'rms-scenario-other-repository-'));
  try {
    sandbox.git('init', '--quiet', otherRepository);

    const { exitCode, output } = await runHiddenCases(
      sandbox,
      { 'secret-case-1.json': roundMoney('S3', SECRET_AMOUNT, SECRET_ROUNDED) },
      otherRepository,
    );

    expect(exitCode, output).toBe(2);
  } finally {
    rmSync(otherRepository, { recursive: true });
  }
});
