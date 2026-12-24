import { expect, test } from '../../support/fixtures.js';
import { NOTHING_LEFT } from '../../support/system.js';

const REFUSAL_TIMEOUT_MS = 60_000;
/** Nobody listens there: RMS must not even try. */
const FOREIGN_TILL = 'http://127.0.0.1:9';

test.describe.configure({ mode: 'default', timeout: 2 * REFUSAL_TIMEOUT_MS });

// Otherwise a real till would get the login of the training till, and nobody would understand its refusal.
const incomplete: Record<string, Record<string, string>> = {
  TILL_LOGIN: { TILL_URL: FOREIGN_TILL, TILL_PASSWORD: 'scenario-secret-7302' },
  TILL_PASSWORD: { TILL_URL: FOREIGN_TILL, TILL_LOGIN: 'scenario' },
};

for (const [missing, environment] of Object.entries(incomplete)) {
  test(`with an own TILL_URL and without ${missing} "pnpm dev" refuses and names what is missing`, async ({ launch }) => {
    const system = await launch({ environment });

    const { exitCode, output } = await system.waitForExit(REFUSAL_TIMEOUT_MS);

    expect(exitCode, output).not.toBe(0);
    expect(output).toContain(missing);
    expect(output, 'the password is nobody else’s business').not.toContain('scenario-secret-7302');
    expect(await system.leftovers()).toEqual(NOTHING_LEFT);
  });
}
