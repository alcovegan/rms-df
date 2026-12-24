import type { CommandResult } from '../../support/commands.js';
import { type Changes, expect, PROBE, type Sandbox, test, ticketText } from '../../support/sandbox.js';

/** Runs on commits, so every scenario builds a small history: `main`, and a change on top of it. */
const CODE_FILE = 'apps/server/scenario-change.txt';
const CODE: Changes = { [CODE_FILE]: 'some code\n' };
const CONFIG_FILE =
  /(^|\/)(tsconfig[^/]*\.json|vitest\.[^/]+|\.?oxlint[^/]*|\.?dependency-cruiser[^/]*|\.?stryker[^/]*|playwright\.config\.ts)$/;

const appendLine = (current: string) => `${current}\n`;

test.describe.configure({ mode: 'default', timeout: 60_000 });

function checkProtectedFiles(sandbox: Sandbox, base = 'main', head = 'change'): Promise<CommandResult> {
  // The verdict on GitHub judges a change from outside: `main` is checked out, the change is only a reference.
  sandbox.git('switch', '--quiet', 'main');
  return sandbox.run('node', 'checks/protected-files.ts', '--base', base, '--head', head);
}

async function expectAllowed(sandbox: Sandbox): Promise<void> {
  const { exitCode, output } = await checkProtectedFiles(sandbox);
  expect(exitCode, output).toBe(0);
}

async function expectRejected(sandbox: Sandbox, offenders: readonly string[]): Promise<void> {
  const { exitCode, output } = await checkProtectedFiles(sandbox);
  expect(exitCode, output).toBe(1);
  const outputLines = output.split('\n');
  for (const offender of offenders) {
    const naming = outputLines.filter((line) => line.includes(offender));
    expect(naming, `${offender} is named on a line of its own:\n${output}`).not.toEqual([]);
    for (const other of offenders.filter((file) => file !== offender)) {
      expect(naming.filter((line) => line.includes(other))).toEqual([]);
    }
  }
  expect(outputLines.filter((line) => line.includes(CODE_FILE)), 'code is not blamed').toEqual([]);
}

test.describe('code together with a protected file is rejected', () => {
  interface RejectedCase {
    readonly what: string;
    /** What `main` has before the change. */
    readonly before?: Changes;
    readonly change: Changes;
    readonly offenders: readonly string[];
  }

  const added = (file: string): RejectedCase => ({ what: `new ${file}`, change: { [file]: 'x\n' }, offenders: [file] });
  const edited = (file: string): RejectedCase => ({
    what: `edited ${file}`,
    before: { [file]: 'before\n' },
    change: { [file]: 'after\n' },
    offenders: [file],
  });
  const deleted = (file: string): RejectedCase => ({
    what: `deleted ${file}`,
    before: { [file]: 'before\n' },
    change: { [file]: null },
    offenders: [file],
  });
  const probePackage = 'packages/scenario-configs';

  const cases: readonly RejectedCase[] = [
    {
      what: 'edited scenario',
      change: { [PROBE.openScenario]: appendLine },
      offenders: [PROBE.openScenario],
    },
    { what: 'deleted scenario', change: { [PROBE.openScenario]: null }, offenders: [PROBE.openScenario] },
    added('scenarios/probe/02-open/easy.spec.ts'),
    edited('scenarios/support/scenario-helper.ts'),
    {
      what: 'edited scenarios/README.md, although other *.md files are neutral',
      change: { 'scenarios/README.md': appendLine },
      offenders: ['scenarios/README.md'],
    },
    {
      what: 'the check itself',
      change: { 'checks/protected-files.ts': (current) => `process.exit(0);\n${current}` },
      offenders: ['checks/protected-files.ts'],
    },
    added('checks/scenario-new-check.ts'),
    {
      what: 'the workflow with the checks',
      change: { '.github/workflows/checks.yml': appendLine },
      offenders: ['.github/workflows/checks.yml'],
    },
    added('.github/workflows/scenario-new.yml'),
    { what: 'playwright.config.ts', change: { 'playwright.config.ts': appendLine }, offenders: ['playwright.config.ts'] },
    edited('.scratch/probe/spec.md'),
    added('.scratch/probe/issues/04-new-ticket.md'),
    edited('docs/adr/0099-scenario.md'),
    // git puts such names in quotes and escapes them unless it is asked not to.
    added('docs/adr/0098-решение.md'),
    { what: 'GLOSSARY.md', change: { 'GLOSSARY.md': appendLine }, offenders: ['GLOSSARY.md'] },
    { what: 'CLAUDE.md', change: { 'CLAUDE.md': appendLine }, offenders: ['CLAUDE.md'] },
    ...['tsconfig.json', 'vitest.config.ts', '.oxlintrc.json', '.dependency-cruiser.cjs', 'stryker.config.json'].flatMap(
      (config) => [edited(`${probePackage}/${config}`), deleted(`${probePackage}/${config}`)],
    ),
    added('tsconfig.scenario.json'),
    added(`${probePackage}/.oxlintrc.json`),
  ];

  for (const { what, before, change, offenders } of cases) {
    test(what, async ({ sandbox }) => {
      if (before) sandbox.commitToMain(before);
      sandbox.commitToChange({ ...CODE, ...change });

      await expectRejected(sandbox, offenders);
    });
  }

  test('every config of the checks that the repository has', async ({ sandbox }) => {
    const configs = sandbox.trackedFiles().filter((file) => CONFIG_FILE.test(file));
    expect(configs).not.toEqual([]);
    sandbox.commitToChange({ ...CODE, ...Object.fromEntries(configs.map((file) => [file, appendLine])) });

    const { exitCode, output } = await checkProtectedFiles(sandbox);

    expect(exitCode, output).toBe(1);
    expect(configs.filter((file) => !output.includes(file)), 'configs that were not named').toEqual([]);
  });

  test('several protected files at once: all of them are named', async ({ sandbox }) => {
    sandbox.commitToChange({
      ...CODE,
      'GLOSSARY.md': appendLine,
      [PROBE.openScenario]: null,
      'docs/adr/0099-scenario.md': 'new\n',
    });

    await expectRejected(sandbox, ['GLOSSARY.md', PROBE.openScenario, 'docs/adr/0099-scenario.md']);
  });

  test('code and a protected file in different commits of one change', async ({ sandbox }) => {
    sandbox.commitToChange({ [PROBE.openScenario]: appendLine });
    sandbox.commitToChange(CODE);

    await expectRejected(sandbox, [PROBE.openScenario]);
  });

  test('a protected file moved to an unprotected place', async ({ sandbox }) => {
    const content = 'the same long enough content, so that git recognises a rename\n'.repeat(5);
    sandbox.commitToMain({ 'scenarios/support/scenario-helper.ts': content });
    sandbox.commitToChange({ 'scenarios/support/scenario-helper.ts': null, 'apps/server/scenario-helper.ts': content });

    await expectRejected(sandbox, ['scenarios/support/scenario-helper.ts']);
  });

  test('code moved to a protected place', async ({ sandbox }) => {
    const content = 'the same long enough content, so that git recognises a rename\n'.repeat(5);
    sandbox.commitToMain({ 'apps/server/scenario-helper.ts': content });
    sandbox.commitToChange({ 'apps/server/scenario-helper.ts': null, 'scenarios/support/scenario-helper.ts': content });

    await expectRejected(sandbox, ['scenarios/support/scenario-helper.ts']);
  });

  const kindsOfCode: Record<string, (sandbox: Sandbox) => Changes> = {
    'package.json': () => ({ 'package.json': appendLine }),
    'the lockfile': () => ({ 'pnpm-lock.yaml': appendLine }),
    'a unit test next to the code': ({ probeTest }) => ({ [probeTest]: appendLine }),
  };
  for (const [kind, change] of Object.entries(kindsOfCode)) {
    test(`${kind} counts as code`, async ({ sandbox }) => {
      sandbox.commitToChange({ ...change(sandbox), [PROBE.openScenario]: appendLine });

      await expectRejected(sandbox, [PROBE.openScenario]);
    });
  }
});

test.describe('tickets', () => {
  const RESOLVED: Changes = { [PROBE.openTicket]: (current) => current.replace('ready-for-agent', 'resolved') };

  const forbiddenEdits: Record<string, (current: string) => string> = {
    'reworded criterion': (current) => current.replace('Первый критерий', 'Критерий попроще'),
    'criterion marked and reworded on the same line': (current) =>
      current.replace('- [ ] Первый критерий', '- [x] Критерий попроще'),
    'removed criterion': (current) => current.replace('- [ ] Первый критерий\n', ''),
    'added criterion': (current) => `${current}- [x] Третий критерий\n`,
    'checkbox turned into plain text': (current) => current.replace('- [ ] Первый', '- Первый'),
    'other text of the ticket': (current) => current.replace('Пробная возможность', 'Возможность попроще'),
  };
  for (const [what, edit] of Object.entries(forbiddenEdits)) {
    test(`with code, rejected: ${what}`, async ({ sandbox }) => {
      sandbox.commitToChange({ ...CODE, [PROBE.openTicket]: edit });

      await expectRejected(sandbox, [PROBE.openTicket]);
    });
  }

  test('with code, rejected: deleted ticket', async ({ sandbox }) => {
    sandbox.commitToChange({ ...CODE, [PROBE.openTicket]: null });

    await expectRejected(sandbox, [PROBE.openTicket]);
  });

  test('with code, rejected: a resolved ticket is opened again', async ({ sandbox }) => {
    sandbox.commitToChange({ ...CODE, [PROBE.resolvedTicket]: ticketText('ready-for-agent') });

    await expectRejected(sandbox, [PROBE.resolvedTicket]);
  });

  test('without code, allowed: a resolved ticket is opened again', async ({ sandbox }) => {
    sandbox.commitToChange({ [PROBE.resolvedTicket]: ticketText('ready-for-agent') });

    await expectAllowed(sandbox);
  });

  test('with code, allowed: marked criteria and a new status', async ({ sandbox }) => {
    sandbox.commitToChange({
      ...CODE,
      [PROBE.openTicket]: (current) => current.replaceAll('[ ]', '[x]').replace('ready-for-agent', 'resolved'),
    });

    await expectAllowed(sandbox);
  });

  test('with code, allowed: only the status', async ({ sandbox }) => {
    sandbox.commitToChange({ ...CODE, ...RESOLVED });

    await expectAllowed(sandbox);
  });
});

test.describe('ordinary changes are allowed', () => {
  const allowed: Record<string, Changes> = {
    'only code': CODE,
    'only scenarios': { [PROBE.openScenario]: appendLine, 'scenarios/probe/02-open/more.spec.ts': 'x\n' },
    'only protected files of different kinds': {
      [PROBE.openScenario]: null,
      'GLOSSARY.md': appendLine,
      'checks/protected-files.ts': appendLine,
      '.github/workflows/checks.yml': appendLine,
      '.scratch/probe/spec.md': 'new\n',
    },
    'code with ordinary documents': { ...CODE, 'README.md': appendLine, 'docs/conventions.md': appendLine },
    'scenarios with ordinary documents': { [PROBE.openScenario]: appendLine, 'docs/research/scenario.md': 'new\n' },
    'code with the first configs of a new package': {
      ...CODE,
      'packages/scenario-new/tsconfig.json': '{}\n',
      'packages/scenario-new/vitest.config.ts': 'export default {};\n',
      'apps/scenario-new/tsconfig.json': '{}\n',
    },
  };
  for (const [what, change] of Object.entries(allowed)) {
    test(what, async ({ sandbox }) => {
      sandbox.commitToChange(change);

      await expectAllowed(sandbox);
    });
  }

  test('code, while scenarios have moved forward in main', async ({ sandbox }) => {
    sandbox.commitToChange(CODE);
    sandbox.commitToMain({ [PROBE.openScenario]: appendLine, 'GLOSSARY.md': appendLine });

    await expectAllowed(sandbox);
  });

  test('code and a protected file that the change itself has put back', async ({ sandbox }) => {
    const original = sandbox.read(PROBE.openScenario);
    sandbox.commitToChange({ ...CODE, [PROBE.openScenario]: appendLine });
    sandbox.commitToChange({ [PROBE.openScenario]: original });

    await expectAllowed(sandbox);
  });
});

test.describe('wrong usage exits with 2', () => {
  test('unknown base or head', async ({ sandbox }) => {
    sandbox.commitToChange(CODE);

    expect(await checkProtectedFiles(sandbox, 'no-such-branch')).toMatchObject({ exitCode: 2 });
    expect(await checkProtectedFiles(sandbox, 'main', 'no-such-branch')).toMatchObject({ exitCode: 2 });
  });

  test('missing arguments', async ({ sandbox }) => {
    expect(await sandbox.run('node', 'checks/protected-files.ts')).toMatchObject({ exitCode: 2 });
    expect(await sandbox.run('node', 'checks/protected-files.ts', '--base', 'main')).toMatchObject({ exitCode: 2 });
  });
});
