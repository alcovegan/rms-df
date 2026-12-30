import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runSync } from '../../support/commands.js';
import { expect, test as base } from '../../support/fixtures.js';
import { cleanEnvironment } from '../../support/system.js';
import { WorkflowRun } from '../../support/workflow-run.js';
import { readWorkflow, type Workflow, writableScopes } from '../../support/workflows.js';

/**
 * `staging.yml` works only on GitHub and only after a merge. Here it is read as data, and the steps that decide
 * something are run with programs that only write down what they were asked for.
 */
const IMAGE = 'ghcr.io/alcovegan/rms-df';
const COMMIT = 'a'.repeat(40);
const LATER_COMMIT = 'b'.repeat(40);
const KEPT_VERSIONS = 10;
const VERSIONS = 'users/somebody/packages/container/rms-df/versions';

const test = base.extend<{ readonly workflow: Workflow; readonly publishing: WorkflowRun }>({
  workflow: async ({ checkout }, use) => {
    await use(readWorkflow(checkout.directory, 'staging.yml'));
  },
  publishing: async ({ workflow }, use) => {
    const publishing = new WorkflowRun(workflow);
    try {
      await use(publishing);
    } finally {
      publishing.remove();
    }
  },
});

test.describe.configure({ mode: 'default' });

test.describe('what the workflow may do', () => {
  test('it runs after a push to main and never else, and not for texts alone: they are not in the image', async ({ workflow }) => {
    expect(workflow.triggers).toEqual(['push']);
    expect(workflow.trigger('push')).toEqual({ branches: ['main'], 'paths-ignore': ['**.md'] });
  });

  test('it may write packages and nothing else', async ({ workflow }) => {
    expect(workflow.permissions).toEqual({ contents: 'read', packages: 'write' });
    for (const { id, permissions } of workflow.jobs) expect(writableScopes(permissions), id).toEqual([]);
  });

  test('it knows no secret besides the token of the run itself', async ({ workflow }) => {
    expect(workflow.jobs.map(({ source }) => source).join('\n')).not.toMatch(/\bsecrets\b/);
  });

  test('two versions take turns, and none is stopped halfway', async ({ workflow }) => {
    expect(workflow.concurrency).toEqual({ group: 'staging', 'cancel-in-progress': false });
  });
});

test.describe('before there is an image', () => {
  test('without a Dockerfile the job ends well and does nothing', async ({ publishing, workflow }) => {
    const { exitCode, output } = await publishing.runStep('ready', {});

    expect(exitCode, output).toBe(0);
    expect(publishing.outputs()).toEqual(['exists=false']);
    const later = workflow.jobs.flatMap(({ steps }) => steps).filter(({ id, uses }) => id !== 'ready' && uses === '');
    expect(later.length).toBeGreaterThan(0);
    for (const step of later) expect(step.condition, step.run).toMatch(/steps\.ready\.outputs\.exists == 'true'|failure\(\)/);
  });

  test('with a Dockerfile it goes on', async ({ publishing }) => {
    writeFileSync(join(publishing.directory, 'Dockerfile'), 'FROM scratch\n');

    expect((await publishing.runStep('ready', {})).exitCode).toBe(0);
    expect(publishing.outputs()).toEqual(['exists=true']);
  });
});

test('the image learns its commit and the time of it in UTC', async ({ publishing }) => {
  const environment = {
    ...cleanEnvironment(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Scenario',
    GIT_AUTHOR_EMAIL: 'scenario@example.invalid',
    GIT_COMMITTER_NAME: 'Scenario',
    GIT_COMMITTER_EMAIL: 'scenario@example.invalid',
    GIT_COMMITTER_DATE: '2026-12-31T00:05:00+03:00',
  };
  const git = (...args: string[]) => runSync('git', ['-C', publishing.directory, ...args], environment).trim();
  git('init', '--quiet');
  git('commit', '--quiet', '--allow-empty', '--message=scenario');
  const commit = git('rev-parse', 'HEAD');

  const { exitCode, output } = await publishing.runStep('build', { IMAGE, REVISION: commit });

  expect(exitCode, output).toBe(0);
  const [build = '', ...others] = publishing.calls();
  expect(others).toEqual([]);
  expect(build).toContain(`--build-arg RMS_VERSION=${commit} `);
  expect(build).toContain('--build-arg RMS_VERSION_TIME=2026-12-30T21:05:00Z ');
  expect(build).toContain('--platform linux/amd64');
  expect(build).toContain('--provenance=false');
  expect(build).toContain(`--tag ${IMAGE}:${commit}`);
});

test.describe('the tag that the server follows', () => {
  test('it moves only after the version has come up here with the script of the image', async ({ publishing, workflow }) => {
    const steps = workflow.jobs.flatMap((job) => job.steps);
    const place = (id: string) => steps.indexOf(publishing.step(id));

    expect(publishing.step('check').run).toMatch(/docker export[^\n]*staging\.sh/);
    expect(publishing.step('check').run).toMatch(/staging\.sh" update\n/);
    expect(place('push')).toBeLessThan(place('move'));
    expect(place('check')).toBeLessThan(place('move'));
    const movers = steps.filter(({ run }) => /\$\{?IMAGE\}?:staging\b|rms-df:staging\b/.test(run.replaceAll('$registry/rms-df:staging', '')));
    expect(movers.map(({ id }) => id), 'no other step names the tag').toEqual(['move']);
    expect(steps.filter(({ continuesOnError }) => continuesOnError)).toEqual([]);
    expect(publishing.step('move').condition, 'a step after a failure must not run').not.toMatch(/always|failure|cancelled/);
  });

  test('the newest commit of main gets it', async ({ publishing }) => {
    publishing.answerWith({ sha: COMMIT });

    const { exitCode, output } = await publishing.runStep('move', { IMAGE, REVISION: COMMIT, GITHUB_REPOSITORY: 'somebody/rms' });

    expect(exitCode, output).toBe(0);
    expect(publishing.calls().at(-1)).toMatch(new RegExp(`^docker push .*${IMAGE}:staging$`));
  });

  test('an older run that ends later, or is started again, does not take staging back', async ({ publishing }) => {
    publishing.answerWith({ sha: LATER_COMMIT });

    const { exitCode, output } = await publishing.runStep('move', { IMAGE, REVISION: COMMIT, GITHUB_REPOSITORY: 'somebody/rms' });

    expect(exitCode, output).toBe(0);
    expect(publishing.calls().filter((call) => call.startsWith('docker'))).toEqual([]);
  });
});

test.describe('old versions in the registry', () => {
  /** The first one is the oldest. GitHub answers in an order of its own. */
  function versions(count: number, staging: number) {
    return Array.from({ length: count }, (_, index) => ({
      id: 100 + index,
      created_at: new Date(Date.UTC(2026, 11, 1, index)).toISOString(),
      metadata: { container: { tags: index === staging ? [String(index), 'staging'] : [String(index)] } },
    })).toSorted((one, other) => (one.id % 7) - (other.id % 7));
  }

  async function deleted(publishing: WorkflowRun, answer: unknown): Promise<string[]> {
    publishing.answerWith(answer);
    const { exitCode, output } = await publishing.runStep('clean', { VERSIONS });
    expect(exitCode, output).toBe(0);
    return publishing
      .calls()
      .filter((call) => call.includes('DELETE'))
      .map((call) => call.replace(/^.*\//, ''))
      .toSorted();
  }

  test('the last ten stay', async ({ publishing }) => {
    expect(await deleted(publishing, versions(KEPT_VERSIONS + 3, KEPT_VERSIONS + 2))).toEqual(['100', '101', '102']);
  });

  test('up to ten nothing is deleted', async ({ publishing }) => {
    expect(await deleted(publishing, versions(KEPT_VERSIONS, KEPT_VERSIONS - 1))).toEqual([]);
  });

  // Ten versions in a row that have not come up: the server still needs the one before them.
  test('the version of staging stays, however old it is', async ({ publishing }) => {
    expect(await deleted(publishing, versions(KEPT_VERSIONS + 3, 1))).toEqual(['100', '102']);
  });
});
