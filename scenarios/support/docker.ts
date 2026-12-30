import { lines, runSync } from './commands.js';
import { type Mapping, parseObjects } from './json.js';

const PROJECT_LABEL = 'com.docker.compose.project';
const SERVICE_LABEL = 'com.docker.compose.service';
const DATABASE_SERVICE = 'database';
const SCENARIO_PROJECT = /^rms-scenario-[a-z0-9-]+$/;

/** Everything here is selected by the exact project label, so other projects on this machine are out of reach. */
function projectFilter(project: string): string[] {
  if (!SCENARIO_PROJECT.test(project)) throw new Error(`Refusing to touch Docker project "${project}"`);
  return ['--filter', `label=${PROJECT_LABEL}=${project}`];
}

export function docker(...args: string[]): string {
  return runSync('docker', args).trim();
}

/** Containers of the project in any state, including created and stopped ones. */
export function projectContainers(project: string): string[] {
  return lines(docker('ps', '--all', '--quiet', '--no-trunc', ...projectFilter(project)));
}

export function projectVolumes(project: string): string[] {
  return lines(docker('volume', 'ls', '--quiet', ...projectFilter(project)));
}

export function databaseContainer(project: string): string {
  return serviceContainer(project, DATABASE_SERVICE);
}

/** The only container of the service, whatever state it is in. */
export function serviceContainer(project: string, service: string): string {
  const serviceFilter = ['--filter', `label=${SERVICE_LABEL}=${service}`];
  const [id, ...others] = lines(
    docker('ps', '--all', '--quiet', '--no-trunc', ...projectFilter(project), ...serviceFilter),
  );
  if (!id || others.length > 0) {
    throw new Error(`Expected one container of service "${service}" in project "${project}"`);
  }
  return id;
}

/** Label by which everything of a project is found and removed again, see `removeProject`. */
export function projectLabel(project: string): string {
  projectFilter(project);
  return `${PROJECT_LABEL}=${project}`;
}

/** Everything Docker knows about the containers. */
export function inspectContainers(containers: readonly string[]): Mapping[] {
  return containers.length === 0 ? [] : parseObjects(docker('inspect', '--type', 'container', ...containers));
}

/** Names of the volumes mounted into the container. */
export function mountedVolumes(container: string): string[] {
  const template = '{{range .Mounts}}{{if eq .Type "volume"}}{{println .Name}}{{end}}{{end}}';
  return lines(docker('inspect', '--format', template, container));
}

/** Addresses of this machine that lead into the container, `127.0.0.1:14812`. */
export function publishedPorts(container: string): string[] {
  return lines(docker('port', container)).map((line) => line.replace(/^.* -> /, ''));
}

export function removeProject(project: string): void {
  const filter = projectFilter(project);
  const containers = projectContainers(project);
  if (containers.length > 0) docker('rm', '--force', '--volumes', ...containers);
  const volumes = projectVolumes(project);
  if (volumes.length > 0) docker('volume', 'rm', '--force', ...volumes);
  const networks = lines(docker('network', 'ls', '--quiet', ...filter));
  if (networks.length > 0) docker('network', 'rm', ...networks);
}
