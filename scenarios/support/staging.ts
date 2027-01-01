import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type TestInfo } from '@playwright/test';

import { type CommandResult, lines, runSync } from './commands.js';
import { databaseContainer, docker, inspectContainers, projectContainers, removeProject, serviceContainer } from './docker.js';
import { test as base } from './fixtures.js';
import { type Mapping, mappingOf, textOf } from './json.js';
import { isPortFree } from './ports.js';
import { descendantsOf, sendSignal } from './processes.js';
import { Registry } from './registry.js';
import { forgetSessions, readerHeaders, registerSystem } from './sessions.js';
import { ImageWorkshop, STAGING_TAG, type StagingVersion, VERSION_LABEL, type VersionChanges } from './staging-images.js';
import { CHICKEN } from './stock-system.js';
import { documentLine, documentOf, type Named, StockApi } from './stock-api.js';
import { createProjectName } from './system.js';
import { waitFor } from './waiting.js';

export { expect } from '@playwright/test';

/** Ports of ticket 04. Every worker of Playwright takes three of them: the registry, the shared stand, the stand of a scenario. */
const FIRST_PORT = 25_900;
const PORTS_PER_WORKER = 3;
const BUILD_TIMEOUT_MS = 900_000;
const INSTALL_TIMEOUT_MS = 180_000;
/** The stand before this one has just been removed. */
const FREE_PORT_TIMEOUT_MS = 10_000;
const UPDATE_TIMEOUT_MS = 300_000;
const ANSWER_TIMEOUT_MS = 30_000;
const LAST_LOG_LINES = 60;
const PRIVATE_FILE = 0o600;
const EXECUTABLE = 0o755;

export const LOGIN = 'rms';
/** New for every run and nowhere in the repository. */
export const PASSWORD = randomBytes(12).toString('hex');
/** Some of the characters mean something else in an address, in a shell or to Compose. */
const OWNER_PASSWORD = `${randomBytes(9).toString('base64url')}+/@%$#owner==`;
/** As `openssl rand -base64` makes them. */
const APP_PASSWORD = `${randomBytes(9).toString('base64url')}+/app==`;

/** Services that work all the time. A migration is over at once. */
export const SERVICES = ['database', 'till', 'server', 'web'] as const;
export type Service = (typeof SERVICES)[number];

/** A program that has just begun to wait for a healthy version need not wait longer than this for a broken one. */
export const SHORT_START_SECONDS = 30;
const USUAL_START_SECONDS = 120;

export interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly text: string;
}

export interface AskOptions {
  readonly login?: string;
  readonly password?: string;
  readonly method?: string;
  /** Without the header at all, as somebody who has just typed the address. */
  readonly isAnonymous?: boolean;
}

export function basicAuthorization(login = LOGIN, password = PASSWORD): string {
  return `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`;
}

/** One call of `staging.sh`, with everything that it has started itself. */
export class StagingCommand {
  readonly exited: Promise<CommandResult>;
  readonly #child: ChildProcess;
  #output = '';
  #hasExited = false;

  constructor(file: string, args: readonly string[], environment: NodeJS.ProcessEnv) {
    // A group of its own, so that `kill` reaches the commands of Docker as well.
    this.#child = spawn(file, [...args], { cwd: tmpdir(), env: environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const collect = (chunk: Buffer) => {
      this.#output += chunk.toString('utf8');
    };
    this.#child.stdout?.on('data', collect);
    this.#child.stderr?.on('data', collect);
    this.exited = new Promise((resolve, reject) => {
      this.#child.once('error', reject);
      this.#child.once('close', (exitCode) => {
        this.#hasExited = true;
        resolve({ exitCode, output: this.#output });
      });
    });
    // Whoever waits for it gets the error as well.
    this.exited.catch(() => {
      this.#hasExited = true;
    });
  }

  get output(): string {
    return this.#output;
  }

  get hasExited(): boolean {
    return this.#hasExited;
  }

  /** Everything at once, also what has left the group: this is how systemd ends a unit. Containers go on working. */
  kill(): void {
    if (this.#child.pid === undefined || this.#hasExited) return;
    const descendants = descendantsOf(this.#child.pid);
    sendSignal(-this.#child.pid, 'SIGKILL');
    for (const { pid } of descendants) sendSignal(pid, 'SIGKILL');
  }
}

export interface ReceivedGoods {
  readonly documentId: string;
}

/** A machine with staging: a folder with `staging.sh` and its settings, a registry, and what the script has made of them. */
export class Stand {
  readonly project = createProjectName();
  readonly home = mkdtempSync(join(tmpdir(), 'rms-scenario-staging-'));
  readonly port: number;
  /** Where its images come from, without a tag. */
  readonly repository: string;
  readonly workshop: ImageWorkshop;
  /** The documents, people and stock of RMS, through the web part and with the password. */
  readonly api: StockApi;
  /** What the script has said when it was called for the first time. */
  installation: CommandResult = { exitCode: null, output: '' };
  /** The version that has to work now. */
  current: StagingVersion;
  readonly #hash: string;
  readonly #commands: StagingCommand[] = [];
  #settings: Readonly<Record<string, string>>;

  constructor(options: { port: number; repository: string; workshop: ImageWorkshop; first: StagingVersion; hash: string }) {
    this.port = options.port;
    this.repository = options.repository;
    this.workshop = options.workshop;
    this.current = options.first;
    this.#hash = options.hash;
    this.api = new StockApi(options.port, { authorization: basicAuthorization() });
    registerSystem([options.port], { project: this.project, headers: { authorization: basicAuthorization() } });
    this.#settings = {
      STAGING_IMAGE: `${options.repository}:${STAGING_TAG}`,
      STAGING_PORT: String(options.port),
      STAGING_PROJECT: this.project,
      STAGING_PASSWORD_HASH: options.hash,
      DATABASE_OWNER_PASSWORD: OWNER_PASSWORD,
      DATABASE_APP_PASSWORD: APP_PASSWORD,
      STAGING_MIN_FREE_GB: '1',
      STAGING_START_SECONDS: String(USUAL_START_SECONDS),
    };
    writeFileSync(this.script, options.first.files['staging.sh']);
    chmodSync(this.script, EXECUTABLE);
    this.writeSettings();
    liveStands.add(this);
  }

  get script(): string {
    return join(this.home, 'staging.sh');
  }

  get settingsFile(): string {
    return join(this.home, 'staging.env');
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  get databaseContainer(): string {
    return databaseContainer(this.project);
  }

  get secrets(): Readonly<Record<'owner' | 'app' | 'hash', string>> {
    return { owner: OWNER_PASSWORD, app: APP_PASSWORD, hash: this.#hash };
  }

  /** Changes some settings for as long as the action runs. Undefined takes a setting away. */
  async withSettings<T>(changes: Readonly<Record<string, string | undefined>>, action: () => Promise<T>): Promise<T> {
    this.writeSettings(changes);
    try {
      return await action();
    } finally {
      this.writeSettings();
    }
  }

  writeSettings(changes: Readonly<Record<string, string | undefined>> = {}): void {
    const settings = Object.entries({ ...this.#settings, ...changes }).filter(([, value]) => value !== undefined);
    writeFileSync(this.settingsFile, settings.map(([name, value]) => `${name}='${value}'\n`).join(''));
    chmodSync(this.settingsFile, PRIVATE_FILE);
  }

  start(...args: string[]): StagingCommand {
    const command = new StagingCommand(this.script, args, bareEnvironment());
    // The script may make the database anew. Sessions are kept otherwise, so that the helpers do not connect to it while
    // the script copies it.
    const forget = () => forgetSessions(this.project);
    forget();
    void command.exited.then(forget, forget);
    this.#commands.push(command);
    return command;
  }

  /** Runs `staging.sh` to its end. */
  async run(...args: string[]): Promise<CommandResult> {
    const command = this.start(...args);
    const timer = setTimeout(() => command.kill(), UPDATE_TIMEOUT_MS);
    try {
      return await command.exited;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The next version for this stand alone. The tag that it follows already names it. */
  publish(changes?: VersionChanges): Promise<StagingVersion> {
    return this.workshop.publish(this.repository, changes);
  }

  /** Brings the version up and expects it to work. */
  async update(version: StagingVersion, ...options: string[]): Promise<void> {
    const { exitCode, output } = await this.run('update', ...options);
    expect(exitCode, output).toBe(0);
    this.current = version;
    await this.expectHealthy();
  }

  async ask(path: string, { login, password, method = 'GET', isAnonymous = false }: AskOptions = {}): Promise<Answer> {
    const response = await fetch(`${this.url}${path}`, {
      method,
      redirect: 'manual',
      headers: isAnonymous
        ? {}
        : { authorization: basicAuthorization(login, password), ...(await this.#session(path, method, login, password)) },
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    return { status: response.status, headers: response.headers, text: await response.text() };
  }

  /** Behind the common password the data of RMS wants a person too (ticket 18). */
  async #session(path: string, method: string, login = LOGIN, password = PASSWORD): Promise<Record<string, string>> {
    const isData = method === 'GET' && path.startsWith('/api/') && !path.startsWith('/api/system/');
    return isData && login === LOGIN && password === PASSWORD ? readerHeaders(this.url) : {};
  }

  /** The current version works as a whole, and it says itself which one it is. No waiting: the script has done that. */
  async expectHealthy(): Promise<void> {
    const version = await this.ask('/api/system/version');
    expect(version.status, version.text).toBe(200);
    expect(JSON.parse(version.text)).toMatchObject({ version: this.current.number });
    expect((await this.ask('/api/system/status')).status).toBe(200);
    expect((await this.ask('/')).text).toContain('<div id="root">');
    expect(this.labels(), 'every program is started by the compose.yaml of this version').toEqual(
      Object.fromEntries(SERVICES.map((service) => [service, this.current.label])),
    );
  }

  /** Whose `compose.yaml` has made the containers. */
  labels(): Readonly<Record<string, string>> {
    return Object.fromEntries(
      SERVICES.map((service) => {
        const config = mappingOf(this.inspect(service)['Config']);
        return [service, textOf(mappingOf(config['Labels'])[VERSION_LABEL])];
      }),
    );
  }

  inspect(service: Service): Mapping {
    return inspectContainers([serviceContainer(this.project, service)])[0] ?? {};
  }

  /** Equal as long as nobody has touched a container: a new one has another id, a started one another time. */
  containers(): readonly string[] {
    return inspectContainers(projectContainers(this.project))
      .map(({ Id, State }) => `${textOf(Id)} ${JSON.stringify(mappingOf(State)['Status'])} ${JSON.stringify(mappingOf(State)['StartedAt'])}`)
      .toSorted();
  }

  runningServices(): string[] {
    const running = inspectContainers(projectContainers(this.project)).filter(({ State }) => mappingOf(State)['Running'] === true);
    return running.map(({ Config }) => textOf(mappingOf(mappingOf(Config)['Labels'])['com.docker.compose.service'])).toSorted();
  }

  /** Digests of the images of staging that are on this machine. */
  imageDigests(): string[] {
    return lines(docker('image', 'ls', '--digests', '--format', '{{.Repository}} {{.Digest}}'))
      .filter((line) => line.startsWith(`${this.repository} `))
      .map((line) => line.split(' ')[1] ?? '')
      .toSorted();
  }

  /** What lies in `releases/` for the version, by the names of the files. */
  release({ number }: StagingVersion): Readonly<Record<string, string>> {
    const folder = join(this.home, 'releases', number);
    return Object.fromEntries(readdirSync(folder).map((file) => [file, readFileSync(join(folder, file), 'utf8')]));
  }

  scriptText(): string {
    return readFileSync(this.script, 'utf8');
  }

  isScriptExecutable(): boolean {
    return (statSync(this.script).mode & EXECUTABLE) === EXECUTABLE;
  }

  /** Somebody has received ten kilograms of chicken. */
  async receiveGoods(): Promise<ReceivedGoods> {
    const [user] = await this.api.users();
    const [warehouse] = await this.api.warehouses();
    const chicken: Named | undefined = (await this.api.stockItems()).find(({ name }) => name === CHICKEN);
    if (!user || !warehouse || !chicken) throw new Error('There is no training group M on staging');
    const document = documentOf(warehouse, [documentLine(chicken, '10', '350')]);
    const { status, body } = await this.api.send('goods_receipt', document, user);
    expect(status, JSON.stringify(body)).toBe(201);
    return { documentId: document.id };
  }

  async recordedDocuments(): Promise<string[]> {
    return (await this.api.auditLog()).map(({ documentId }) => documentId);
  }

  /** What the script has printed so far must not have a secret in it. */
  printedSecrets(): string[] {
    const printed = this.#commands.map(({ output }) => output).join('\n');
    return Object.entries(this.secrets)
      .filter(([, secret]) => printed.includes(secret) || printed.includes(encodeURIComponent(secret)))
      .map(([name]) => name);
  }

  /** For a scenario that has failed: what the script has said and what the programs say. */
  describe(): string {
    const said = this.#commands.map(({ output }, index) => `--- call ${index + 1} of staging.sh\n${output}`);
    const logs = projectContainers(this.project).map((container) => {
      const name = docker('inspect', '--format', '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}', container);
      return `--- ${name}\n${runSync('sh', ['-c', `docker logs --tail ${LAST_LOG_LINES} "$1" 2>&1`, 'sh', container])}`;
    });
    const text = [...said, ...logs].join('\n');
    // The report of GitHub is public.
    return Object.values(this.secrets).reduce((hidden, secret) => hidden.replaceAll(secret, '***'), text);
  }

  remove(): void {
    for (const command of this.#commands) command.kill();
    removeProject(this.project);
    rmSync(this.home, { recursive: true, force: true });
    liveStands.delete(this);
  }
}

const liveStands = new Set<Stand>();
const liveRegistries = new Set<Registry>();

// The last resort for a worker that ends without its teardown, for example after a second Ctrl+C.
process.on('exit', () => {
  for (const stand of liveStands) stand.remove();
  for (const registry of liveRegistries) registry.remove();
});

/** Nearly nothing, as for a unit of systemd: what the script needs has to be in its settings. */
function bareEnvironment(): NodeJS.ProcessEnv {
  const { PATH, HOME, DOCKER_HOST, DOCKER_CONTEXT, DOCKER_CONFIG, XDG_RUNTIME_DIR } = process.env;
  return { PATH, HOME, DOCKER_HOST, DOCKER_CONTEXT, DOCKER_CONFIG, XDG_RUNTIME_DIR };
}

/** By the Caddy of the image: it is the one that has to understand the result. */
function hashPassword(workshop: ImageWorkshop): string {
  const caddy = workshop.imageFiles.find((file) => /(^|\/)bin\/caddy$/.test(file));
  if (!caddy) throw new Error('There is no Caddy in the image');
  return docker('run', '--rm', '--network', 'none', '--entrypoint', `/${caddy}`, workshop.image, 'hash-password', '--plaintext', PASSWORD);
}

interface Workplace {
  readonly workshop: ImageWorkshop;
  readonly hash: string;
  readonly sharedPort: number;
  readonly ownPort: number;
}

async function prepareWorkplace(parallelIndex: number, use: (workplace: Workplace) => Promise<void>): Promise<void> {
  const registryPort = FIRST_PORT + parallelIndex * PORTS_PER_WORKER;
  await waitForFreePort(registryPort);
  const registry = new Registry(createProjectName(), registryPort);
  liveRegistries.add(registry);
  let workshop: ImageWorkshop | undefined;
  try {
    await registry.start();
    workshop = await ImageWorkshop.open(registry);
    await use({ workshop, hash: hashPassword(workshop), sharedPort: registryPort + 1, ownPort: registryPort + 2 });
  } finally {
    workshop?.remove();
    registry.remove();
    liveRegistries.delete(registry);
  }
}

function waitForFreePort(port: number): Promise<true> {
  return waitFor(`port ${port} of ticket 04 is free`, FREE_PORT_TIMEOUT_MS, async () => (await isPortFree(port)) || undefined);
}

/** An empty machine on which `staging.sh update` was called once. Nothing of it is left afterwards. */
async function withStand({ workshop, hash }: Workplace, port: number, use: (stand: Stand) => Promise<void>): Promise<void> {
  await waitForFreePort(port);
  const repository = workshop.newRepository();
  const stand = new Stand({ port, repository, workshop, first: await workshop.publishFirst(repository), hash });
  try {
    stand.installation = await stand.run('update');
    if (stand.installation.exitCode !== 0) throw new Error(`Staging was not installed:\n${stand.describe()}`);
    await use(stand);
  } finally {
    stand.remove();
  }
}

/** After every scenario: what helps to understand a failure, and what has to be true for all of them. */
async function endScenario(testInfo: TestInfo, stand: Pick<Stand, 'describe' | 'printedSecrets'>): Promise<void> {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('staging', { body: stand.describe(), contentType: 'text/plain' });
  }
  expect(stand.printedSecrets(), 'secrets in what staging.sh has printed').toEqual([]);
}

/** Everything that would leave something behind for the next scenario is missing here. */
export type SharedStand = Omit<Stand, 'publish' | 'update' | 'receiveGoods' | 'current' | 'remove'> & { readonly current: StagingVersion };

export interface TestFixtures {
  /** With its first version, and nobody has used it before. For every scenario that changes a version or the data. */
  readonly stand: Stand;
  /** The same for all scenarios that only look, or that put everything back at once. */
  readonly sharedStand: SharedStand;
}
export interface WorkerFixtures {
  readonly workplace: Workplace;
  readonly standOfWorker: SharedStand;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  workplace: [
    async ({}, use, workerInfo) => {
      await prepareWorkplace(workerInfo.parallelIndex, use);
    },
    { scope: 'worker', timeout: BUILD_TIMEOUT_MS },
  ],
  standOfWorker: [
    async ({ workplace }, use) => {
      await withStand(workplace, workplace.sharedPort, use);
    },
    { scope: 'worker', timeout: INSTALL_TIMEOUT_MS },
  ],
  sharedStand: async ({ standOfWorker }, use, testInfo) => {
    await use(standOfWorker);
    await endScenario(testInfo, standOfWorker);
  },
  stand: [
    async ({ workplace }, use, testInfo) => {
      await withStand(workplace, workplace.ownPort, async (stand) => {
        await use(stand);
        await endScenario(testInfo, stand);
      });
    },
    { timeout: INSTALL_TIMEOUT_MS },
  ],
});
