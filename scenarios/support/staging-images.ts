import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { parse, stringify } from 'yaml';

import { type Checkout, createCheckout } from './checkout.js';
import { lines, run, runSync } from './commands.js';
import { docker, projectLabel, removeProject } from './docker.js';
import { type Mapping, mappingOf, parseObject, parseObjects } from './json.js';
import type { Registry } from './registry.js';
import { createProjectName } from './system.js';

const BUILD_TIMEOUT_MS = 600_000;
const SMALL_BUILD_TIMEOUT_MS = 120_000;
const REPOSITORY = 'rms-df';
/** The names of these look like RMS or lie next to it, but they are somebody else's. */
const FOREIGN_REPOSITORIES = ['rms-df-tools', 'rms'] as const;
export const STAGING_TAG = 'staging';
/** Every version carries it on its containers, so one can see whose `compose.yaml` has made them. */
export const VERSION_LABEL = 'scenario.version';
const REVISION_LABEL = 'org.opencontainers.image.revision';
const EXECUTABLE = 0o755;
const FIRST_VERSION_TIME = Date.parse('2026-12-30T11:05:00Z');
const MINUTE_MS = 60_000;

/** What must stay outside of the image. Every one of them has this word in it. */
export const DECOY = 'scenario-decoy';
const DECOYS = ['.env', 'apps/server/.env.local', '.git/config', `node_modules/${DECOY}/index.js`, `apps/web/dist/${DECOY}.js`];

/** Files of the repository inside the image. Where the repository lies there is up to the author of the image. */
const FILES = {
  script: /(^|\/)deploy\/staging\/staging\.sh$/,
  compose: /(^|\/)deploy\/staging\/compose\.yaml$/,
  caddyfile: /(^|\/)deploy\/staging\/Caddyfile$/,
  server: /(^|\/)apps\/server\/src\/main\.ts$/,
  journal: /(^|\/)apps\/server\/migrations\/meta\/_journal\.json$/,
} as const;
type FileName = keyof typeof FILES;

/** Between two statements of one migration. */
const NEXT_STATEMENT = '\n--> statement-breakpoint\n';

export interface VersionChanges {
  /** Statements of one more migration. */
  readonly migration?: readonly string[];
  /** A module that takes the place of the server. */
  readonly server?: string;
  /** Variables that the server gets although the image says otherwise. */
  readonly serverVariables?: Readonly<Record<string, string>>;
}

export interface StagingVersion {
  /** As a commit of `main`: 40 digits. */
  readonly number: string;
  readonly time: string;
  readonly digest: string;
  /** What `VERSION_LABEL` says on its containers. The very first version has no label. */
  readonly label: string;
  /** How many migrations it brings. A version knows nothing about those that another scenario has added before it. */
  readonly migrations: number;
  /** The files that a version brings for the machine it works on. */
  readonly files: Readonly<Record<'compose.yaml' | 'Caddyfile' | 'staging.sh', string>>;
}

async function dockerSlowly(timeoutMs: number, ...args: string[]): Promise<void> {
  const { exitCode, output } = await run('docker', args, { timeoutMs });
  if (exitCode !== 0) throw new Error(`docker ${args[0]} ended with ${exitCode}:\n${output.slice(-8_000)}`);
}

/** Adds something to every service of a `compose.yaml`, however it is written. */
function editCompose(source: string, label: string, serverVariables: Readonly<Record<string, string>> = {}): string {
  const compose = mappingOf(parse(source, { merge: true }));
  const services = Object.entries(mappingOf(compose['services'])).map(([name, value]) => {
    const service = mappingOf(value);
    const labels = { ...pairsOf(service['labels']), [VERSION_LABEL]: label };
    if (name !== 'server') return [name, { ...service, labels }] as const;
    return [name, { ...service, labels, environment: { ...pairsOf(service['environment']), ...serverVariables } }] as const;
  });
  // In quotes: Compose reads some plain words in another way than this library.
  return stringify({ ...compose, services: Object.fromEntries(services) }, { defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' });
}

/** Compose takes `{ A: b }` as well as `['A=b']`. */
function pairsOf(value: unknown): Readonly<Record<string, unknown>> {
  if (!Array.isArray(value)) return mappingOf(value);
  return Object.fromEntries(
    value.map(String).map((pair) => {
      const separator = pair.indexOf('=');
      return separator === -1 ? [pair, null] : [pair.slice(0, separator), pair.slice(separator + 1)];
    }),
  );
}

/**
 * Makes versions of RMS. The image itself is built from the tree under test. All other versions are the same image with a
 * few files on top of it, that takes seconds. They exist only in the registry, as on GitHub, and not on this machine.
 */
export class ImageWorkshop {
  /** Names of all files in the image. */
  readonly imageFiles: readonly string[];
  readonly #image: string;
  readonly #project: string;
  readonly #checkout: Checkout;
  readonly #registry: Registry;
  readonly #paths: Readonly<Record<FileName, string>>;
  readonly #number: string;
  #made = 0;
  #repositories = 0;

  private constructor(options: {
    image: string;
    project: string;
    checkout: Checkout;
    registry: Registry;
    imageFiles: readonly string[];
    number: string;
  }) {
    this.#image = options.image;
    this.#project = options.project;
    this.#checkout = options.checkout;
    this.#registry = options.registry;
    this.#number = options.number;
    this.imageFiles = options.imageFiles;
    this.#paths = {
      script: this.#pathOf('script'),
      compose: this.#pathOf('compose'),
      caddyfile: this.#pathOf('caddyfile'),
      server: this.#pathOf('server'),
      journal: this.#pathOf('journal'),
    };
  }

  static async open(registry: Registry): Promise<ImageWorkshop> {
    const project = createProjectName();
    const image = `rms-scenario-image:${project}`;
    const checkout = createCheckout();
    // The same for every worker: then Docker does the work only once.
    const number = '0123456789abcdef0123456789abcdef01234567';
    try {
      for (const decoy of DECOYS) {
        const file = join(checkout.directory, decoy);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, `${DECOY}=1\n`);
      }
      await dockerSlowly(
        BUILD_TIMEOUT_MS,
        'build',
        '--progress=plain',
        `--build-arg=RMS_VERSION=${number}`,
        `--build-arg=RMS_VERSION_TIME=${new Date(FIRST_VERSION_TIME).toISOString()}`,
        `--tag=${image}`,
        checkout.directory,
      );
      const container = docker('create', '--label', projectLabel(project), image, 'true');
      const imageFiles = lines(runSync('sh', ['-c', 'docker export "$1" | tar -tf -', 'sh', container]));
      return new ImageWorkshop({ image, project, checkout, registry, imageFiles, number });
    } catch (error) {
      removeImage(image, project);
      checkout.remove();
      throw error;
    }
  }

  /** The name of a place in the registry that nobody else uses, so that every stand has a tag `staging` of its own. */
  newRepository(): string {
    this.#repositories += 1;
    return `${this.#registry.address}/stand-${this.#repositories}/${REPOSITORY}`;
  }

  /** The image on this machine under a name that has nothing to do with staging. */
  get image(): string {
    return this.#image;
  }

  /** The image as it was built. Only its label is new, so that no other image has the same id. */
  publishFirst(repository: string): Promise<StagingVersion> {
    this.#made += 1;
    return this.#publish({ repository, number: this.#number, time: new Date(FIRST_VERSION_TIME).toISOString(), label: '', files: new Map(), variables: {} });
  }

  /** The next version, and the tag `staging` already names it. */
  publish(repository: string, { migration, server, serverVariables }: VersionChanges = {}): Promise<StagingVersion> {
    this.#made += 1;
    const label = `v${this.#made}`;
    const number = randomBytes(20).toString('hex');
    const time = new Date(FIRST_VERSION_TIME + this.#made * MINUTE_MS).toISOString();
    const files = new Map([
      [this.#paths.compose, editCompose(this.#read('deploy/staging/compose.yaml'), label, serverVariables)],
      [this.#paths.caddyfile, `${this.#read('deploy/staging/Caddyfile')}\n# ${label}\n`],
      [this.#paths.script, `${this.#read('deploy/staging/staging.sh')}\n# ${label}\n`],
    ]);
    if (server !== undefined) files.set(this.#paths.server, server);
    if (migration) {
      const { file, text, journal } = this.#nextMigration(migration);
      files.set(this.#paths.journal, journal).set(file, text);
    }
    return this.#publish({ repository, number, time, label, files, variables: { RMS_VERSION: number, RMS_VERSION_TIME: time } });
  }

  whileRegistryIsSilent<T>(action: () => Promise<T>): Promise<T> {
    return this.#registry.whileSilent(action);
  }

  /** Images on this machine that are not of staging, although their names look like it. Returns their names. */
  async leaveForeignImages(repository: string): Promise<string[]> {
    const names = FOREIGN_REPOSITORIES.map((foreign) => `${dirname(repository)}/${foreign}:kept`);
    for (const name of names) await this.#build(name, [`FROM ${this.#image}`, `LABEL scenario.foreign=${name}`], new Map());
    return names;
  }

  remove(): void {
    // Everything with the address of this registry is the work of this scenario: nobody else knows the address.
    const names = lines(docker('image', 'ls', '--format', '{{.Repository}} {{.ID}}'))
      .filter((line) => line.startsWith(`${this.#registry.address}/`))
      .map((line) => line.split(' ')[1] ?? '');
    if (names.length > 0) docker('image', 'rm', '--force', ...new Set(names));
    removeImage(this.#image, this.#project);
    this.#checkout.remove();
  }

  #read(path: string): string {
    return readFileSync(join(this.#checkout.directory, path), 'utf8');
  }

  #pathOf(name: FileName): string {
    const found = this.imageFiles.filter((file) => FILES[name].test(file));
    if (found.length !== 1) throw new Error(`Expected one file ${String(FILES[name])} in the image, found: ${found.join(', ')}`);
    return `/${found[0]}`;
  }

  /** The migrations of the tree under test. */
  #journal(): { readonly journal: Mapping; readonly entries: readonly Mapping[] } {
    const journal = parseObject(this.#read('apps/server/migrations/meta/_journal.json'));
    return { journal, entries: parseObjects(JSON.stringify(journal['entries'])) };
  }

  /** Later than all earlier ones, also than those of versions that have failed. */
  #nextMigration(statements: readonly string[]): { file: string; text: string; journal: string } {
    const { journal, entries } = this.#journal();
    const last = entries.at(-1);
    if (!last) throw new Error('There are no migrations yet');
    const tag = `9${String(this.#made).padStart(3, '0')}_scenario`;
    const next = { ...last, idx: entries.length, when: Number(last['when']) + this.#made * MINUTE_MS, tag };
    return {
      file: join(dirname(this.#paths.journal), '..', `${tag}.sql`),
      text: statements.join(NEXT_STATEMENT),
      journal: JSON.stringify({ ...journal, entries: [...entries, next] }),
    };
  }

  async #publish(version: {
    readonly repository: string;
    readonly number: string;
    readonly time: string;
    readonly label: string;
    readonly files: ReadonlyMap<string, string>;
    readonly variables: Readonly<Record<string, string>>;
  }): Promise<StagingVersion> {
    const { repository, number, time, label, files, variables } = version;
    const tag = `made-${this.#made}`;
    const name = `${repository}:${tag}`;
    const instructions = [
      `FROM ${this.#image}`,
      `LABEL ${REVISION_LABEL}=${number} scenario.repository=${repository}`,
      ...Object.entries(variables).map(([variable, value]) => `ENV ${variable}=${value}`),
    ];
    await this.#build(name, instructions, files);
    await dockerSlowly(SMALL_BUILD_TIMEOUT_MS, 'push', '--quiet', name);
    docker('image', 'rm', name);
    const digest = await this.#registry.moveTag(repository.slice(this.#registry.address.length + 1), tag, STAGING_TAG);
    const textOfFile = (path: string, source: string) => files.get(path) ?? this.#read(source);
    return {
      number,
      time,
      digest,
      label,
      migrations: this.#journal().entries.length + (files.has(this.#paths.journal) ? 1 : 0),
      files: {
        'compose.yaml': textOfFile(this.#paths.compose, 'deploy/staging/compose.yaml'),
        Caddyfile: textOfFile(this.#paths.caddyfile, 'deploy/staging/Caddyfile'),
        'staging.sh': textOfFile(this.#paths.script, 'deploy/staging/staging.sh'),
      },
    };
  }

  /** File by file: a copied folder would change the rights of the one that is there already. */
  async #build(name: string, instructions: readonly string[], files: ReadonlyMap<string, string>): Promise<void> {
    const context = mkdtempSync(join(tmpdir(), 'rms-scenario-image-'));
    try {
      const copies = [...files].map(([path, text], index) => {
        const source = join(context, `file-${index}`);
        writeFileSync(source, text);
        chmodSync(source, EXECUTABLE);
        return `COPY file-${index} ${path}`;
      });
      writeFileSync(join(context, 'Dockerfile'), `${[...instructions, ...copies].join('\n')}\n`);
      await dockerSlowly(SMALL_BUILD_TIMEOUT_MS, 'build', '--quiet', `--tag=${name}`, context);
    } finally {
      rmSync(context, { recursive: true, force: true });
    }
  }
}

function removeImage(image: string, project: string): void {
  removeProject(project);
  if (docker('image', 'ls', '--quiet', image) !== '') docker('image', 'rm', '--force', image);
}
