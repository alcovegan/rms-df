import { type Changes, expect, type Sandbox, test } from '../../support/sandbox.js';
import { commandsOf, readWorkflow } from '../../support/workflows.js';

/** They have scenarios of their own and need the branches of a real change. */
const CHECKS_OF_A_CHANGE = /checks\/(protected-files|scenarios|earlier-tests)\.ts/;

test.describe.configure({ mode: 'default', timeout: 300_000 });

/** Commands that judge the code on GitHub, exactly as the workflow calls them. */
function commandsOnGithub(sandbox: Sandbox): string[] {
  return readWorkflow(sandbox.directory, 'checks.yml')
    .jobs.flatMap(commandsOf)
    .filter((command) => /^node checks\//.test(command) && !CHECKS_OF_A_CHANGE.test(command));
}

/** Root scripts are open to the author of the code, so the scenarios replace them with a script that always passes. */
const neutraliseScripts: Changes = {
  'package.json': (current) => {
    const manifest = JSON.parse(current);
    const scripts = Object.fromEntries(Object.keys(manifest.scripts).map((name) => [name, 'node --eval ""']));
    return `${JSON.stringify({ ...manifest, scripts }, null, 2)}\n`;
  },
};

test('all commands pass on a correct repository, without the scripts of package.json', async ({ sandbox }) => {
  sandbox.commitToChange(neutraliseScripts);
  const commands = commandsOnGithub(sandbox);
  expect(commands).not.toEqual([]);

  for (const command of commands) {
    const { exitCode, output } = await sandbox.run('sh', '-c', command);
    expect(exitCode, `${command}\n${output}`).toBe(0);
  }
});

const spoiledChanges: Record<string, (sandbox: Sandbox) => Changes> = {
  'a type error': ({ probeCode }) => ({
    [probeCode]: (current) => `${current}\nexport const scenarioNumber: number = 'text';\n`,
  }),
  'a violation of the code rules': ({ probeCode }) => ({
    [probeCode]: (current) => current.replace('  return', '  debugger;\n  return'),
  }),
  'a failing unit test': ({ probeTest }) => ({
    [probeTest]: (current) => current.replace("toBe('abab')", "toBe('ab')"),
  }),
  // Neither types nor tests look at this file, only the build does.
  'a page that cannot be built': () => ({
    'apps/web/index.html': (current) => current.replace(/src="[^"]+"/, 'src="/src/no-such-file.tsx"'),
  }),
};
for (const [what, spoil] of Object.entries(spoiledChanges)) {
  test(`${what} is caught although package.json scripts are neutralised`, async ({ sandbox }) => {
    sandbox.commitToChange({ ...neutraliseScripts, ...spoil(sandbox) });

    const outputs: string[] = [];
    for (const command of commandsOnGithub(sandbox)) {
      const { exitCode, output } = await sandbox.run('sh', '-c', command);
      if (exitCode !== 0) return;
      outputs.push(`${command}\n${output}`);
    }
    throw new Error(`Every command has passed:\n${outputs.join('\n')}`);
  });
}
