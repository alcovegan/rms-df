import { expect, test } from '../../support/fixtures.js';
import {
  commandsOf,
  namesOf,
  readOwnActionSteps,
  readWorkflow,
  readWorkflows,
  type Workflow,
  writableScopes,
} from '../../support/workflows.js';

/**
 * GitHub Actions cannot run here, so the workflows are read as data. That they really stop a spoiled change is proved
 * separately on GitHub.
 */
const COMMIT_SHA = /@[0-9a-f]{40}$/;
const FINAL_JOB = 'all';

test.describe.configure({ mode: 'default' });

function jobsWithRights(workflow: Workflow): string[] {
  return workflow.jobs.flatMap((job) =>
    writableScopes(job.permissions ?? workflow.permissions).map((scope) => `${job.id}: ${scope}`),
  );
}

test.describe('all workflows and actions', () => {
  test('actions are pinned by commit', ({ checkout }) => {
    const jobs = readWorkflows(checkout.directory).flatMap((workflow) => workflow.jobs);
    const steps = [...jobs.flatMap((job) => job.steps), ...readOwnActionSteps(checkout.directory)];
    const actions = steps
      .map(({ uses }) => uses)
      .filter((uses) => uses !== '' && !uses.startsWith('./'));

    expect(actions).not.toEqual([]);
    expect(actions.filter((uses) => !COMMIT_SHA.test(uses))).toEqual([]);
  });

  test('pull_request_target is not used', ({ checkout }) => {
    for (const workflow of readWorkflows(checkout.directory)) {
      expect(workflow.triggers, workflow.file).not.toContain('pull_request_target');
    }
  });

  // Other workflows may need them, a deployment for example.
  test('the checks and the verdict get no secrets', ({ checkout }) => {
    for (const file of ['checks.yml', 'verdict.yml']) {
      // The parsed jobs, not the text of the file: a comment may well say that there are no secrets.
      const jobs = readWorkflow(checkout.directory, file)
        .jobs.map(({ source }) => source)
        .join('\n');
      expect(jobs.replaceAll('secrets.GITHUB_TOKEN', ''), file).not.toMatch(/\bsecrets\b/);
    }
  });

  test('packages are installed without running anything the change has brought', ({ checkout }) => {
    const jobs = readWorkflows(checkout.directory).flatMap((workflow) => workflow.jobs);
    const commands = [...jobs, { steps: readOwnActionSteps(checkout.directory) }].flatMap(commandsOf);
    const installs = commands.filter((command) => /\bpnpm (install|i|ci)\b/.test(command));

    expect(installs).not.toEqual([]);
    for (const flag of ['--ignore-scripts', '--ignore-pnpmfile']) {
      expect(installs.filter((command) => !command.includes(flag)), flag).toEqual([]);
    }
  });

  test('every workflow states its permissions', ({ checkout }) => {
    for (const workflow of readWorkflows(checkout.directory)) {
      const isStated = workflow.permissions !== undefined || workflow.jobs.every((job) => job.permissions !== undefined);
      expect(isStated, `${workflow.file} relies on the settings of the repository`).toBe(true);
    }
  });
});

test.describe('checks.yml', () => {
  test('runs on every pull request and on main', ({ checkout }) => {
    const workflow = readWorkflow(checkout.directory, 'checks.yml');

    expect(workflow.triggers).toEqual(expect.arrayContaining(['pull_request', 'push']));
    const { branches, paths, 'paths-ignore': pathsIgnore, types } = workflow.trigger('pull_request');
    expect({ branches, paths, pathsIgnore, types }, 'no pull request is skipped').toEqual({});
    expect(workflow.trigger('push')['branches']).toEqual(['main']);
  });

  test('can only read', ({ checkout }) => {
    expect(jobsWithRights(readWorkflow(checkout.directory, 'checks.yml'))).toEqual([]);
  });

  test('runs the checks directly and compares a change with its base', ({ checkout }) => {
    const workflow = readWorkflow(checkout.directory, 'checks.yml');
    const commands = workflow.jobs.flatMap(commandsOf);

    expect(commands).toContainEqual(expect.stringContaining('node checks/boundaries.ts'));
    expect(commands).toContainEqual(expect.stringMatching(/node checks\/scenarios\.ts\b.*--base/));
    expect(commands).toContainEqual(expect.stringMatching(/node checks\/earlier-tests\.ts\b.*--base/));
    for (const job of workflow.jobs.filter(({ id }) => id !== FINAL_JOB)) {
      expect(commandsOf(job), `job ${job.id}`).toContainEqual(expect.stringMatching(/\bnode checks\//));
    }
  });

  test('no failure is forgiven', ({ checkout }) => {
    const { jobs } = readWorkflow(checkout.directory, 'checks.yml');

    for (const job of jobs) {
      expect(job.continuesOnError, job.id).toBe(false);
      expect(job.steps.filter((step) => step.continuesOnError), job.id).toEqual([]);
      expect(commandsOf(job).filter((command) => /\|\|\s*(true|:|exit 0)/.test(command)), job.id).toEqual([]);
    }
  });

  test('the last job waits for all others and demands success, so a skipped job fails too', ({ checkout }) => {
    const { jobs } = readWorkflow(checkout.directory, 'checks.yml');
    const last = jobs.find(({ id }) => id === FINAL_JOB);
    const others = jobs.map(({ id }) => id).filter((id) => id !== FINAL_JOB);

    expect(others).not.toEqual([]);
    expect(last?.needs.toSorted()).toEqual(others.toSorted());
    expect(last?.condition).toContain('always()');
    expect(last?.source, 'it looks at the results of the jobs').toMatch(/needs\b/);
    expect(last?.source, 'it compares with "success", not only with "failure"').toContain('success');
  });
});

test.describe('verdict.yml', () => {
  test('follows every run of the checks, from the version in main', ({ checkout }) => {
    const verdict = readWorkflow(checkout.directory, 'verdict.yml');
    const checks = readWorkflow(checkout.directory, 'checks.yml');

    expect(verdict.triggers).toEqual(['workflow_run']);
    const { workflows, types } = verdict.trigger('workflow_run');
    expect(workflows).toEqual([checks.name]);
    // On "requested" the status becomes "pending", so an old green one does not outlive a new run.
    expect(new Set(namesOf(types))).toEqual(new Set(['requested', 'completed']));
    expect(verdict.jobs.map(({ source }) => source).join('\n')).toContain('pending');
  });

  test('may write nothing but a commit status', ({ checkout }) => {
    const rights = jobsWithRights(readWorkflow(checkout.directory, 'verdict.yml'));

    expect(new Set(rights.map((right) => right.replace(/^.*: /, '')))).toEqual(new Set(['statuses']));
  });

  test('checks protected files and sets the status "checks"', ({ checkout }) => {
    const verdict = readWorkflow(checkout.directory, 'verdict.yml');

    expect(verdict.jobs.flatMap(commandsOf).join('\n')).toContain('checks/protected-files.ts');
    const jobs = verdict.jobs.map(({ source }) => source).join('\n');
    expect(jobs).toMatch(/statuses|createCommitStatus/);
    expect(jobs).toMatch(/context\\?["']?\s*[:=]\s*\\?["']?checks\b/);
  });

  test('never runs code of the change', ({ checkout }) => {
    const { jobs } = readWorkflow(checkout.directory, 'verdict.yml');

    for (const job of jobs) {
      const checkouts = job.steps.filter(({ uses }) => uses.startsWith('actions/checkout@'));
      for (const step of checkouts) expect(JSON.stringify(step.with), 'main is checked out').not.toMatch(/head_(sha|ref|branch)|refs\/pull|pull_request/);
      const commands = commandsOf(job);
      expect(commands.filter((command) => /\b(pnpm|npm|npx|yarn|corepack)\b/.test(command))).toEqual([]);
      expect(commands.filter((command) => /\bgit\b.*\b(checkout|switch|merge|reset|worktree)\b/.test(command))).toEqual([]);
    }
  });
});
