import type { CommandResult } from '../../support/commands.js';
import { DONE, expect, PROBE, type Sandbox, scenarioText, test, ticketText } from '../../support/sandbox.js';

const RESOLVE_OPEN_TICKET = { [PROBE.openTicket]: ticketText('resolved') };
const BROKEN = 'broken\n';

test.describe.configure({ mode: 'default', timeout: 120_000 });

function runScenarios(sandbox: Sandbox, ...args: string[]): Promise<CommandResult> {
  return sandbox.run('node', 'checks/scenarios.ts', '--base', 'main', ...args);
}

/** Whether the list has the scenario folder, or files in it, under this mark only. */
function isListedOnlyAs(output: string, mark: 'in-force' | 'waiting', folder: string): boolean {
  const marks = output
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .filter(([, path]) => path !== undefined && `${path}/`.startsWith(`${folder}/`))
    .map(([found]) => found);
  return marks.length > 0 && marks.every((found) => found === mark);
}

test('the list separates scenarios in force from those that wait for their ticket', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, [PROBE.openValue]: DONE });

  const { exitCode, output } = await runScenarios(sandbox, '--list');

  expect(exitCode, output).toBe(0);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/01-resolved'), output).toBe(true);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/02-open'), output).toBe(true);
  expect(isListedOnlyAs(output, 'waiting', 'scenarios/probe/03-later'), output).toBe(true);
});

test('a ticket is looked up in its own feature, not by number alone', async ({ sandbox }) => {
  sandbox.commitToChange({
    '.scratch/other/issues/01-same-number.md': ticketText('ready-for-agent'),
    'scenarios/other/01-first/value.spec.ts': scenarioText(PROBE.laterValue),
  });

  const { exitCode, output } = await runScenarios(sandbox, '--list');

  expect(exitCode, output).toBe(0);
  expect(isListedOnlyAs(output, 'waiting', 'scenarios/other/01-first'), output).toBe(true);
  expect(isListedOnlyAs(output, 'in-force', 'scenarios/probe/01-resolved'), output).toBe(true);
});

test('failing scenarios of open tickets are reported as waiting and do not fail the check', async ({ sandbox }) => {
  sandbox.commitToChange({ 'scenarios/probe/03-later/more.spec.ts': scenarioText(PROBE.laterValue) });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).toBe(0);
  expect(output).toContain('ждёт тикета 02');
  expect(output).toContain('ждёт тикета 03');
  expect(output).not.toContain('ждёт тикета 01');
});

test('a ticket resolved by the change puts its scenarios in force: unfinished code fails', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, 'apps/server/scenario-change.txt': 'unfinished\n' });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('a ticket resolved by the change puts its scenarios in force: finished code passes', async ({ sandbox }) => {
  sandbox.commitToChange({ ...RESOLVE_OPEN_TICKET, [PROBE.openValue]: DONE });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).toBe(0);
});

test('code that breaks a scenario of an earlier ticket fails', async ({ sandbox }) => {
  sandbox.commitToChange({ [PROBE.resolvedValue]: BROKEN });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('opening a resolved ticket again does not switch its scenarios off', async ({ sandbox }) => {
  sandbox.commitToChange({ [PROBE.resolvedTicket]: ticketText('ready-for-agent'), [PROBE.resolvedValue]: BROKEN });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
});

test('a scenario folder without a ticket fails the check and is named', async ({ sandbox }) => {
  sandbox.commitToChange({ 'scenarios/probe/77-nobody/value.spec.ts': scenarioText(PROBE.resolvedValue) });

  const { exitCode, output } = await runScenarios(sandbox);

  expect(exitCode, output).not.toBe(0);
  expect(output).toContain('scenarios/probe/77-nobody');
});
