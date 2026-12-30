import { docker, projectLabel, removeProject } from './docker.js';
import { waitFor } from './waiting.js';

/** The tag `2` of 2026-12-30. The registry of GitHub speaks the same language. */
const IMAGE = 'registry:2@sha256:a3d8aaa63ed8681a604f1dea0aa03f100d5895b6a58ace528858a7b332415373';
const PORT_INSIDE = 5_000;
const START_TIMEOUT_MS = 30_000;
const ANSWER_TIMEOUT_MS = 10_000;
/** What an image may be described with: one of Docker or of OCI, for one platform or for several. */
const MANIFESTS = [
  'application/vnd.docker.distribution.manifest.v2+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.oci.image.index.v1+json',
].join(', ');

/** A registry of images only for this machine. Docker trusts addresses of the machine itself without encryption. */
export class Registry {
  readonly address: string;
  readonly #project: string;
  #container = '';

  /** @param project Matches the rule in `docker.ts`, otherwise nothing could be cleaned up. */
  constructor(project: string, port: number) {
    this.#project = project;
    this.address = `127.0.0.1:${port}`;
  }

  async start(): Promise<void> {
    const publish = `${this.address}:${PORT_INSIDE}`;
    this.#container = docker('run', '--detach', '--label', projectLabel(this.#project), '--publish', publish, IMAGE);
    await waitFor('the registry answers', START_TIMEOUT_MS, async () => {
      try {
        const { ok } = await fetch(`http://${this.address}/v2/`, { signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
        return ok || undefined;
      } catch {
        // Not listening yet.
        return undefined;
      }
    });
  }

  /** The tag of the repository now names the image that another tag names. Returns its digest. */
  async moveTag(repository: string, from: string, to: string): Promise<string> {
    const manifests = `http://${this.address}/v2/${repository}/manifests`;
    const found = await fetch(`${manifests}/${from}`, { headers: { accept: MANIFESTS }, signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) });
    if (!found.ok) throw new Error(`The registry has no ${repository}:${from}, it answered ${found.status}`);
    const moved = await fetch(`${manifests}/${to}`, {
      method: 'PUT',
      headers: { 'content-type': found.headers.get('content-type') ?? '' },
      body: await found.arrayBuffer(),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    const digest = moved.headers.get('docker-content-digest');
    if (!moved.ok || !digest) throw new Error(`The registry did not move the tag ${to}: ${moved.status} ${await moved.text()}`);
    return digest;
  }

  /** It still takes connections, but nobody answers while the action runs. */
  async whileSilent<T>(action: () => Promise<T>): Promise<T> {
    docker('pause', this.#container);
    try {
      return await action();
    } finally {
      docker('unpause', this.#container);
    }
  }

  remove(): void {
    removeProject(this.#project);
  }
}
