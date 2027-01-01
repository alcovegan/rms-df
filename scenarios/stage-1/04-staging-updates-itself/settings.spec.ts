import { query } from '../../support/database.js';
import { expect, shareSystem, test } from '../../support/fixtures.js';
import { acceptsConnections, findFreePort } from '../../support/ports.js';
import { Program, type ProgramName } from '../../support/program.js';
import { runInstalled } from '../../support/repository-command.js';
import { dismissGuest } from '../../support/sessions.js';
import { readTillAccess } from '../../support/training-till.js';
import { APP_PASSWORD, serverEnvironment } from '../../support/version-api.js';

/**
 * On staging the programs live in different containers. Here nothing is in a container except for the database: the
 * scenarios look only at what each variable changes. The defaults are checked by ticket 01.
 */
const LOOPBACK = '127.0.0.1';
/** Only this machine can reach it either. A Mac has just one address that begins with 127. */
const SECOND_LOOPBACK = process.platform === 'linux' ? '127.0.0.2' : '::1';
/** Characters that mean something else in an address. */
const OWNER_PASSWORD = 'own/er+pass:w@rd=%41';
const NOBODY = 'database.invalid';

const COMMANDS = {
  'db:migrate': ['db:migrate'],
  'group:create': ['group:create', 'M'],
  'stock:recalculate': ['stock:recalculate'],
} as const;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const runningSystem = shareSystem({ environment: { DATABASE_APP_PASSWORD: APP_PASSWORD } });

test.describe('where a program listens', () => {
  const variables: Record<ProgramName, string> = { server: 'HOST', till: 'TRAINING_TILL_HOST' };

  async function withProgram(
    name: ProgramName,
    directory: string,
    host: string,
    action: (program: Program, port: number) => Promise<void>,
  ): Promise<void> {
    const port = await findFreePort();
    const { login, password } = readTillAccess(directory);
    const environment =
      name === 'server'
        ? serverEnvironment(runningSystem(), directory, port)
        : { TRAINING_TILL_PORT: String(port), TRAINING_TILL_LOGIN: login, TRAINING_TILL_PASSWORD: password };
    const program = new Program(name, { directory, environment: { ...environment, [variables[name]]: host } });
    try {
      await action(program, port);
    } finally {
      program.kill();
    }
  }

  for (const name of ['server', 'till'] as const) {
    test(`the ${name} listens where ${variables[name]} says and nowhere else`, async ({ checkout }) => {
      await withProgram(name, checkout.directory, SECOND_LOOPBACK, async (program, port) => {
        await program.waitUntilListening(port, SECOND_LOOPBACK);

        expect(await acceptsConnections(port, LOOPBACK)).toBe(false);
      });
    });

    for (const host of ['http://0.0.0.0', 'two words']) {
      test(`the ${name} refuses ${variables[name]} "${host}" and names only the variable`, async ({ checkout }) => {
        await withProgram(name, checkout.directory, host, async (program) => {
          expect(await program.waitUntilRefused()).not.toBe(0);

          expect(program.output).toContain(variables[name]);
          expect(program.output).not.toContain(host);
        });
      });
    }
  }
});

test.describe('commands that open the database', () => {
  /** `pnpm dev` has its own environment, so the command gets the variables of the system once more. */
  function runCommand(directory: string, command: keyof typeof COMMANDS, environment: Readonly<Record<string, string>>) {
    const { ports, project } = runningSystem();
    return runInstalled(directory, COMMANDS[command], {
      COMPOSE_PROJECT_NAME: project,
      DATABASE_PORT: String(ports.database),
      DATABASE_APP_PASSWORD: APP_PASSWORD,
      ...environment,
    });
  }

  for (const command of ['db:migrate', 'group:create', 'stock:recalculate'] as const) {
    test(`${command} looks for the database at DATABASE_HOST and logs in with DATABASE_OWNER_PASSWORD`, async ({ checkout }) => {
      const { databaseContainer } = runningSystem();
      const run = (environment: Readonly<Record<string, string>>) => runCommand(checkout.directory, command, environment);
      const own = { DATABASE_OWNER_PASSWORD: OWNER_PASSWORD };
      // This command is not run by `runCommand`, which sees to it otherwise.
      if (command === 'group:create') dismissGuest(runningSystem().project);
      try {
        query(databaseContainer, `alter role rms password '${OWNER_PASSWORD}'`);

        const elsewhere = await run({ ...own, DATABASE_HOST: NOBODY });
        const withoutPassword = await run({ DATABASE_HOST: 'localhost' });
        const right = await run({ ...own, DATABASE_HOST: 'localhost' });

        expect(elsewhere.exitCode, elsewhere.output).not.toBe(0);
        expect(withoutPassword.exitCode, withoutPassword.output).not.toBe(0);
        expect(right.exitCode, right.output).toBe(0);
        for (const { output } of [elsewhere, withoutPassword, right]) {
          expect(output).not.toContain(OWNER_PASSWORD);
          expect(output).not.toContain(encodeURIComponent(OWNER_PASSWORD));
        }
      } finally {
        query(databaseContainer, "alter role rms password 'rms'");
      }
    });

    test(`${command} refuses a wrong DATABASE_HOST and names only the variable`, async ({ checkout }) => {
      const { exitCode, output } = await runCommand(checkout.directory, command, { DATABASE_HOST: 'two words' });

      expect(exitCode).not.toBe(0);
      expect(output).toContain('DATABASE_HOST');
      expect(output).not.toContain('two words');
    });
  }
});
