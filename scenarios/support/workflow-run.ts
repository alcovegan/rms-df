import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type CommandResult, lines, run } from './commands.js';
import { cleanEnvironment } from './system.js';
import type { Step, Workflow } from './workflows.js';

/**
 * Stands in the place of a program that would reach outside: it writes down how it was called and prints a prepared
 * answer. `--jq` of `gh` works for real.
 */
const DUMMY = `#!/usr/bin/env bash
printf '%s' "$(basename "$0")" >> "$DUMMY_CALLS"
printf ' %s' "$@" >> "$DUMMY_CALLS"
printf '\\n' >> "$DUMMY_CALLS"
filter=.
raw=
for argument in "$@"; do
  [ "$argument" = DELETE ] && exit 0
  [ "$raw" = next ] && { filter=$argument; raw=--raw-output; }
  [ "$argument" = --jq ] && raw=next
done
if [ "$(basename "$0")" = gh ] && [ -f "$DUMMY_ANSWER" ]; then jq $raw "$filter" "$DUMMY_ANSWER"; fi
`;

/** Runs single steps of a workflow in an empty folder. What they do outside of it is only written down. */
export class WorkflowRun {
  readonly directory = realpathSync(mkdtempSync(join(tmpdir(), 'rms-scenario-workflow-')));
  readonly #workflow: Workflow;
  readonly #tools = join(this.directory, '.tools');

  constructor(workflow: Workflow) {
    this.#workflow = workflow;
    mkdirSync(this.#tools);
    for (const name of ['docker', 'gh']) {
      writeFileSync(join(this.#tools, name), DUMMY);
      chmodSync(join(this.#tools, name), 0o755);
    }
  }

  step(id: string): Step {
    const step = this.#workflow.jobs.flatMap(({ steps }) => steps).find((one) => one.id === id);
    if (!step) throw new Error(`${this.#workflow.file} has no step with the id "${id}"`);
    return step;
  }

  /**
   * As GitHub does it with `shell: bash`.
   * @param variables Take the place of everything that GitHub would put into the step.
   */
  runStep(id: string, variables: Readonly<Record<string, string>>): Promise<CommandResult> {
    const script = join(this.#tools, 'step.sh');
    writeFileSync(script, this.step(id).run);
    return run('bash', ['--noprofile', '--norc', '-eo', 'pipefail', script], {
      cwd: this.directory,
      env: {
        ...cleanEnvironment(),
        PATH: `${this.#tools}:${process.env['PATH'] ?? ''}`,
        DUMMY_CALLS: join(this.#tools, 'calls'),
        DUMMY_ANSWER: join(this.#tools, 'answer'),
        GITHUB_OUTPUT: join(this.#tools, 'output'),
        RUNNER_TEMP: this.#tools,
        ...variables,
      },
    });
  }

  /** What `gh` gets as an answer to any question. */
  answerWith(json: unknown): void {
    writeFileSync(join(this.#tools, 'answer'), JSON.stringify(json));
  }

  calls(): string[] {
    return this.#read('calls');
  }

  /** What the steps have left for the later ones. */
  outputs(): string[] {
    return this.#read('output');
  }

  remove(): void {
    rmSync(this.directory, { recursive: true, force: true });
  }

  #read(name: string): string[] {
    const file = join(this.#tools, name);
    return existsSync(file) ? lines(readFileSync(file, 'utf8')) : [];
  }
}
