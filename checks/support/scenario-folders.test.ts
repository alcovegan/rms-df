import { expect, test } from 'vitest';

import { sortScenarios } from './scenario-folders.ts';
import type { Tree } from './tree.ts';

function treeOf(files: Readonly<Record<string, string>>): Tree {
  return { files: new Set(Object.keys(files)), read: (path) => files[path] ?? '' };
}

const TICKETS = {
  '.scratch/stage-1/issues/01-first.md': '**Status:** resolved\n',
  '.scratch/stage-1/issues/02-second.md': '**Status:** ready-for-agent\n',
};
const SCENARIOS = {
  'scenarios/README.md': '',
  'scenarios/support/system.ts': '',
  'scenarios/stage-1/01-first/a.spec.ts': '',
  'scenarios/stage-1/01-first/b.spec.ts': '',
  'scenarios/stage-1/02-another-name/a.spec.ts': '',
};

test('scenarios are in force once their ticket is resolved, others wait', () => {
  const tree = treeOf({ ...TICKETS, ...SCENARIOS });

  expect(sortScenarios(tree, [tree])).toEqual({
    inForce: [{ path: 'scenarios/stage-1/01-first', feature: 'stage-1', ticket: '01' }],
    waiting: [{ path: 'scenarios/stage-1/02-another-name', feature: 'stage-1', ticket: '02' }],
    ownerless: [],
  });
});

test('it is enough that the ticket is resolved in one of the versions', () => {
  const change = treeOf({ ...SCENARIOS, '.scratch/stage-1/issues/02-second.md': 'Status: resolved\n' });
  const main = treeOf(TICKETS);

  expect(sortScenarios(change, [change, main]).waiting).toEqual([]);
});

test.each([
  ['scenarios/stage-1/03-no-ticket/a.spec.ts', 'scenarios/stage-1/03-no-ticket'],
  ['scenarios/stage-2/01-other-feature/a.spec.ts', 'scenarios/stage-2/01-other-feature'],
  ['scenarios/stage-1/lost.spec.ts', 'scenarios/stage-1/lost.spec.ts'],
  ['scenarios/lost.test.ts', 'scenarios/lost.test.ts'],
])('%s belongs to no ticket and would never run', (file, named) => {
  const tree = treeOf({ ...TICKETS, [file]: '' });

  expect(sortScenarios(tree, [tree]).ownerless).toEqual([named]);
});
