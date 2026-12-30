import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { type Mapping, mappingOf, textOf } from './json.js';

export const WORKFLOWS_DIRECTORY = '.github/workflows';
const ACTIONS_DIRECTORY = '.github/actions';
const YAML_FILE = /\.ya?ml$/;

/** GitHub accepts one name, a list of names or a mapping with settings. */
export function namesOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.map(String);
  return Object.keys(mappingOf(value));
}

export interface Step {
  readonly id: string;
  readonly condition: string;
  readonly environment: Mapping;
  readonly run: string;
  readonly uses: string;
  readonly with: Mapping;
  readonly continuesOnError: boolean;
}

export interface Job {
  readonly id: string;
  readonly condition: string;
  readonly needs: string[];
  readonly permissions: unknown;
  readonly continuesOnError: boolean;
  readonly steps: Step[];
  /** The whole job as JSON, to look for expressions wherever they are. */
  readonly source: string;
}

export interface Workflow {
  readonly file: string;
  readonly name: string;
  readonly source: string;
  readonly triggers: string[];
  readonly permissions: unknown;
  readonly concurrency: Mapping;
  readonly environment: Mapping;
  readonly jobs: Job[];
  trigger(name: string): Mapping;
}

function toStep(value: unknown): Step {
  const step = mappingOf(value);
  return {
    id: textOf(step['id']),
    condition: textOf(step['if']),
    environment: mappingOf(step['env']),
    run: textOf(step['run']),
    uses: textOf(step['uses']),
    with: mappingOf(step['with']),
    continuesOnError: Boolean(step['continue-on-error']),
  };
}

function toJob([id, value]: [string, unknown]): Job {
  const job = mappingOf(value);
  const steps = Array.isArray(job['steps']) ? job['steps'].map(toStep) : [];
  // A job may be a call of another workflow, then the call takes the place of its steps.
  if (typeof job['uses'] === 'string') steps.push(toStep({ uses: job['uses'] }));
  return {
    id,
    condition: textOf(job['if']),
    needs: namesOf(job['needs']),
    permissions: job['permissions'],
    continuesOnError: Boolean(job['continue-on-error']),
    steps,
    source: JSON.stringify(value),
  };
}

export function readWorkflow(repository: string, file: string): Workflow {
  const source = readFileSync(join(repository, WORKFLOWS_DIRECTORY, file), 'utf8');
  const content: unknown = parse(source);
  const workflow = mappingOf(content);
  return {
    file,
    name: textOf(workflow['name'], `${WORKFLOWS_DIRECTORY}/${file}`),
    source,
    triggers: namesOf(workflow['on']),
    permissions: workflow['permissions'],
    concurrency: mappingOf(workflow['concurrency']),
    environment: mappingOf(workflow['env']),
    jobs: Object.entries(mappingOf(workflow['jobs'])).map(toJob),
    trigger: (name) => mappingOf(mappingOf(workflow['on'])[name]),
  };
}

export function readWorkflows(repository: string): Workflow[] {
  return readdirSync(join(repository, WORKFLOWS_DIRECTORY))
    .filter((file) => YAML_FILE.test(file))
    .map((file) => readWorkflow(repository, file));
}

/** Steps of the actions that live in this repository. */
export function readOwnActionSteps(repository: string): Step[] {
  const directory = join(repository, ACTIONS_DIRECTORY);
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => YAML_FILE.test(file))
    .flatMap((file) => {
      const action: unknown = parse(readFileSync(join(directory, file), 'utf8'));
      const steps = mappingOf(mappingOf(action)['runs'])['steps'];
      return Array.isArray(steps) ? steps.map(toStep) : [];
    });
}

/** Scopes a `permissions` value lets the job write to. */
export function writableScopes(permissions: unknown): string[] {
  if (permissions === 'write-all') return ['everything'];
  return Object.entries(mappingOf(permissions))
    .filter(([, level]) => level === 'write')
    .map(([scope]) => scope);
}

/** Commands of a job, one per line of its `run` steps. */
export function commandsOf({ steps }: { readonly steps: readonly Step[] }): string[] {
  return steps
    .flatMap((step) => step.run.split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}
