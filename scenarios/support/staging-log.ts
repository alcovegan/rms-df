import { expect } from '@playwright/test';

import { type CommandResult, lines } from './commands.js';

const TIME = /\d{2}:\d{2}/;

/** Whoever reads the journal of the machine has to know when it was, line by line. */
export function expectTimeInEveryLine({ output }: CommandResult): void {
  expect(lines(output).filter((line) => !TIME.test(line)), 'lines without a time').toEqual([]);
}
