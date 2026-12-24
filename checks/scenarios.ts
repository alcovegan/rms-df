/**
 * Script: acceptance scenarios that have to pass now.
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: runs the scenarios of resolved tickets and names those that wait for their ticket. Also checks that a ticket
 *   says what it means: a wrong status word would leave its scenarios out for good.
 * Context: scenarios are written before the code and land in `main` while they still fail. A change with the code marks
 *   its ticket as resolved, and from that moment the scenarios have to pass, in this change and in all later ones.
 * When to use: GitHub runs it for every change. By hand before a pull request.
 * When not to use: to run the scenarios of an open ticket, `pnpm test:scenarios <folder>`.
 * Inputs: the files on the disk. With --base also the tickets of that version: what is resolved there stays in force.
 * Outputs: the report of Playwright, skipped scenarios and those that have to fail, exit code 0 or 1, 2 for wrong usage.
 * Side effects: scenarios start systems in Docker under names of their own and remove them. Safe to repeat.
 *
 * Usage:
 *   node checks/scenarios.ts --base main
 *   node checks/scenarios.ts --base main --list
 *   node checks/scenarios.ts --base main --shard 1/2
 *
 * Related: scenarios/README.md, docs/conventions.md
 */
import { parseArgs } from 'node:util';

import { FAILED, PASSED, runCheck } from './support/cli.ts';
import { resolveCommit, treeOfCommit } from './support/git.ts';
import { findEmptyFolders, judgeRun, runScenarios } from './support/run-tests.ts';
import { sortScenarios } from './support/scenario-folders.ts';
import { findTicketProblems } from './support/tickets.ts';
import { workingTree } from './support/working-tree.ts';

await runCheck(async () => {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, list: { type: 'boolean' }, shard: { type: 'string' } },
  });
  const change = workingTree();
  const versions = values.base === undefined ? [change] : [change, treeOfCommit(resolveCommit(values.base))];
  const sorted = sortScenarios(change, versions);
  const { inForce, waiting, ownerless } = sorted;

  const problems = [
    ...ownerless.map((path) => `${path}: нет тикета, к которому относятся эти сценарии`),
    ...findTicketProblems(change, sorted),
  ];
  for (const problem of problems) console.error(problem);
  if (values.list) {
    for (const { path } of inForce) console.log(`in-force ${path}`);
    for (const { path } of waiting) console.log(`waiting ${path}`);
  } else {
    for (const { path, ticket } of waiting) console.log(`${path}: ждёт тикета ${ticket}`);
  }
  if (problems.length > 0) return FAILED;
  if (values.list) return PASSED;

  const empty = await findEmptyFolders(inForce);
  for (const { path } of empty) console.error(`${path}: здесь нет ни одного сценария`);
  if (empty.length > 0) return FAILED;
  return judgeRun(await runScenarios(inForce, { shard: values.shard }));
});
