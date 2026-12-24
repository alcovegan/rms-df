import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The single source of the default ports. `.env.example` shows the same values to a person. */
const DEFAULT_PORTS = { PORT: 14810, WEB_PORT: 14811, DATABASE_PORT: 14812, TRAINING_TILL_PORT: 14813 } as const;
const DEFAULT_PROJECT = 'rms';
const MAX_PORT = 65_535;

export type PortName = keyof typeof DEFAULT_PORTS;

export interface DevSettings {
  readonly ports: Readonly<Record<PortName, number>>;
  /** Name of the Docker Compose project: systems with different names do not touch each other. */
  readonly project: string;
  /** The same name and password are written in compose.yaml. The database is reachable only from this machine. */
  readonly databaseUrl: string;
}

function readPort(name: PortName, environment: NodeJS.ProcessEnv): number {
  const text = environment[name];
  if (!text) return DEFAULT_PORTS[name];
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > MAX_PORT) {
    throw new Error(`${name}=${text}: нужен номер порта от 1 до ${MAX_PORT}.`);
  }
  return port;
}

export function readDevSettings(environment: NodeJS.ProcessEnv): DevSettings {
  const ports = {
    PORT: readPort('PORT', environment),
    WEB_PORT: readPort('WEB_PORT', environment),
    DATABASE_PORT: readPort('DATABASE_PORT', environment),
    TRAINING_TILL_PORT: readPort('TRAINING_TILL_PORT', environment),
  };
  const entries = Object.entries(ports);
  for (const [index, [name, port]] of entries.entries()) {
    const same = entries.slice(index + 1).find(([, other]) => other === port);
    if (same) throw new Error(`${name} и ${same[0]} указывают на один порт ${port}. Задайте разные.`);
  }
  return {
    ports,
    project: environment['COMPOSE_PROJECT_NAME'] || DEFAULT_PROJECT,
    databaseUrl: `postgres://rms:rms@127.0.0.1:${ports.DATABASE_PORT}/rms`,
  };
}

/** Adds the variables of `.env`, if there is one. Variables that are already set win. */
export function loadEnvironmentFile(): void {
  const file = `${REPOSITORY_ROOT}.env`;
  if (existsSync(file)) process.loadEnvFile(file);
}
