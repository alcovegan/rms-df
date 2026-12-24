import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type CommandResult, run } from '../../support/commands.js';
import { expect, test } from '../../support/fixtures.js';
import { cleanEnvironment, createProjectName } from '../../support/system.js';

const COMMAND_TIMEOUT_MS = 180_000;
const PACKAGES = ['apps/server', 'apps/web', 'packages/domain'];
const GENERATED_DIRECTORIES = new Set(['node_modules', 'dist', 'build', 'coverage']);
const TEST_FILE = /\.(test|spec)\.tsx?$/;
const SOURCE_FILE = /(?<!\.d|\.config)\.tsx?$/;
const TYPE_ERROR = `\nexport const scenarioTypeError: number = 'not a number';\n`;
const SYNTAX_ERROR = '\nexport const = ;\n';
const FAILING_TEST = `\nthrow new Error('this test file fails on purpose');\n`;

test.describe.configure({ mode: 'default', timeout: 2 * COMMAND_TIMEOUT_MS });

function pnpm(directory: string, command: string): Promise<CommandResult> {
  const env = { ...cleanEnvironment(), COMPOSE_PROJECT_NAME: createProjectName() };
  return run('pnpm', [command], { cwd: directory, env, timeoutMs: COMMAND_TIMEOUT_MS });
}

function filesIn(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return GENERATED_DIRECTORIES.has(entry.name) ? [] : filesIn(path);
    return [path];
  });
}

/** Appends the text to the files, runs the action and restores the files. */
async function withDamagedFiles<T>(files: readonly string[], text: string, action: () => Promise<T>): Promise<T> {
  expect(files, 'there are files to damage').not.toEqual([]);
  const originals = files.map((file) => ({ file, content: readFileSync(file, 'utf8') }));
  try {
    for (const { file, content } of originals) writeFileSync(file, content + text);
    return await action();
  } finally {
    for (const { file, content } of originals) writeFileSync(file, content);
  }
}

for (const command of ['typecheck', 'lint', 'test', 'build']) {
  test(`"pnpm ${command}" passes in a clean copy of the repository`, async ({ checkout }) => {
    const { exitCode, output } = await pnpm(checkout.directory, command);

    expect(exitCode, output).toBe(0);
  });
}

for (const name of PACKAGES) {
  test(`"pnpm typecheck" notices a type error in ${name}`, async ({ checkout }) => {
    const sources = filesIn(join(checkout.directory, name)).filter(
      (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file),
    );

    const { exitCode, output } = await withDamagedFiles(sources, TYPE_ERROR, () =>
      pnpm(checkout.directory, 'typecheck'),
    );

    expect(exitCode, output).not.toBe(0);
  });
}

for (const command of ['lint', 'build']) {
  test(`"pnpm ${command}" fails on broken code`, async ({ checkout }) => {
    const sources = filesIn(join(checkout.directory, 'apps/web')).filter(
      (file) => SOURCE_FILE.test(file) && !TEST_FILE.test(file),
    );

    const { exitCode, output } = await withDamagedFiles(sources, SYNTAX_ERROR, () =>
      pnpm(checkout.directory, command),
    );

    expect(exitCode, output).not.toBe(0);
  });
}

test('"pnpm test" fails when a test fails', async ({ checkout }) => {
  const [testFile] = ['apps', 'packages']
    .flatMap((directory) => filesIn(join(checkout.directory, directory)))
    .filter((file) => TEST_FILE.test(file));

  const { exitCode, output } = await withDamagedFiles(testFile ? [testFile] : [], FAILING_TEST, () =>
    pnpm(checkout.directory, 'test'),
  );

  expect(exitCode, output).not.toBe(0);
});

test('README names the one command that starts the system', ({ checkout }) => {
  expect(readFileSync(join(checkout.directory, 'README.md'), 'utf8')).toContain('pnpm dev');
});

test('the architecture and the code rules are described', ({ checkout }) => {
  const architecture = readFileSync(join(checkout.directory, 'docs/architecture.md'), 'utf8');
  const conventions = readFileSync(join(checkout.directory, 'docs/conventions.md'), 'utf8');

  for (const name of PACKAGES) expect(architecture).toContain(name);
  expect(conventions.trim()).not.toBe('');
});
