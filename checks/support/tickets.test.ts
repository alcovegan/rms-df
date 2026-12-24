import { expect, test } from 'vitest';

import { sortScenarios } from './scenario-folders.ts';
import { findTicketProblems } from './tickets.ts';
import type { Tree } from './tree.ts';

const PATH = '.scratch/stage-1/issues/03-till.md';
const SCENARIO = 'scenarios/stage-1/03-till/till.spec.ts';

function problemsOf(ticket: string, files: readonly string[] = [SCENARIO]): string[] {
  const texts = new Map([[PATH, ticket], ...files.map((file) => [file, ''] as const)]);
  const tree: Tree = { files: new Set(texts.keys()), read: (path) => texts.get(path) ?? '' };
  return findTicketProblems(tree, sortScenarios(tree, [tree]));
}

test.each([
  ['open', '**Status:** ready-for-agent\n\n- [x] Один\n- [ ] Два\n'],
  ['taken by somebody', '**Status:** claimed\n\n- [ ] Один\n'],
  ['without criteria', 'Status: needs-info\n'],
  ['refused', 'Status: wontfix\n'],
  ['resolved with every box ticked', '**Status:** resolved\n\n- [x] Один\n- [X] Два\n'],
])('nothing is wrong with a ticket that is %s', (_what, ticket) => {
  expect(problemsOf(ticket)).toEqual([]);
});

test.each([
  ['an unknown status', 'Status: done\n', /done/],
  ['no status', '- [ ] Один\n', /Status/],
  ['resolved, but a box is empty', 'Status: resolved\n- [x] Один\n- [ ] Два\n', /критери/],
  ['every box ticked, but not resolved', 'Status: ready-for-agent\n- [x] Один\n', /resolved/],
])('%s is named together with the ticket', (_what, ticket, reason) => {
  const [problem, ...others] = problemsOf(ticket);

  expect(others).toEqual([]);
  expect(problem).toContain(PATH);
  expect(problem).toMatch(reason);
});

test('a resolved ticket needs scenarios or a reason why it has none', () => {
  const ticket = 'Status: resolved\n- [x] Один\n';

  expect(problemsOf(ticket, [])).toEqual([expect.stringMatching(/сценари/)]);
  expect(problemsOf(ticket, ['scenarios/stage-2/03-till/till.spec.ts'])).toEqual([expect.stringMatching(/сценари/)]);
  expect(problemsOf(`${ticket}\nБез сценариев: меняются только документы\n`, [])).toEqual([]);
  expect(problemsOf(`${ticket}\nБез сценариев:\n`, [])).toHaveLength(1);
});
