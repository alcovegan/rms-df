import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { expect, test } from '@playwright/test';

import { run } from './commands.js';

/** What comes back in place of an answer if the calculation throws. */
export const REFUSED = 'refused';

/**
 * Calls a calculation of `packages/domain` by its name for every input, the way `checks/hidden-cases.ts` does it: plain
 * data in, plain data out. The packages of the directory have to be installed.
 */
export async function calculate(directory: string, name: string, inputs: readonly unknown[]): Promise<unknown> {
  const domain = pathToFileURL(join(directory, 'packages/domain/src/index.ts')).href;
  // Linux allows 128 KiB for one argument of a program, so the data goes into a file.
  const dataFile = test.info().outputPath('inputs.json');
  writeFileSync(dataFile, JSON.stringify(inputs));
  const program = `
    import { readFileSync } from 'node:fs';
    const { calculations } = await import(${JSON.stringify(domain)});
    const calculate = calculations[${JSON.stringify(name)}];
    if (!calculate) throw new Error('There is no calculation "${name}"');
    const answer = (input) => { try { return calculate(input); } catch { return '${REFUSED}'; } };
    console.log(JSON.stringify(JSON.parse(readFileSync(${JSON.stringify(dataFile)}, 'utf8')).map(answer)));`;
  const { exitCode, output } = await run('node', ['--input-type=module', '--eval', program], { cwd: directory });
  expect(exitCode, output).toBe(0);
  return JSON.parse(output);
}
