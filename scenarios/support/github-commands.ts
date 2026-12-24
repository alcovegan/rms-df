import { expect } from '@playwright/test';

import type { Sandbox } from './sandbox.js';
import { commandsOf, readWorkflow } from './workflows.js';

/** They have scenarios of their own and need the branches of a real change. */
const CHECKS_OF_A_CHANGE = /checks\/(protected-files|scenarios|earlier-tests)\.ts/;

/** Commands that judge the code on GitHub, exactly as the workflow calls them. */
export function commandsOnGithub(sandbox: Sandbox): string[] {
  const commands = readWorkflow(sandbox.directory, 'checks.yml')
    .jobs.flatMap(commandsOf)
    .filter((command) => command.startsWith('node checks/') && !CHECKS_OF_A_CHANGE.test(command));
  expect(commands, 'checks.yml calls the checks').not.toEqual([]);
  return commands;
}

export async function expectAllCommandsPass(sandbox: Sandbox, variables: NodeJS.ProcessEnv = {}): Promise<void> {
  for (const command of commandsOnGithub(sandbox)) {
    const { exitCode, output } = await sandbox.runWith(variables, 'sh', '-c', command);
    expect(exitCode, `${command}\n${output}`).toBe(0);
  }
}

/** At least one command fails and names the offender, so a crash for another reason does not count. */
export async function expectSomeCommandFails(
  sandbox: Sandbox,
  offender: string,
  variables: NodeJS.ProcessEnv = {},
): Promise<void> {
  const outputs: string[] = [];
  for (const command of commandsOnGithub(sandbox)) {
    const { exitCode, output } = await sandbox.runWith(variables, 'sh', '-c', command);
    if (exitCode !== 0 && output.includes(offender)) return;
    outputs.push(`${command}: exit code ${exitCode}\n${output}`);
  }
  throw new Error(`No command has failed because of ${offender}:\n${outputs.join('\n')}`);
}
