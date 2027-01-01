import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { readAddress } from '../apps/server/src/settings.ts';

export const REPOSITORY_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The single source of the default ports. `.env.example` shows the same values to a person. */
const DEFAULT_PORTS = { PORT: 14810, WEB_PORT: 14811, DATABASE_PORT: 14812, TRAINING_TILL_PORT: 14813 } as const;
const DEFAULT_PROJECT = 'rms';
/** The database of "pnpm dev": the same password is written in compose.yaml, and only this machine can reach it. */
const DEFAULT_DATABASE_HOST = '127.0.0.1';
const DEFAULT_OWNER_PASSWORD = 'rms';
/** "pnpm dev" listens only there. */
const PAGE_HOST = '127.0.0.1';
/** A name or four numbers. Neither a protocol nor a port. */
const HOST_NAME = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/i;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;
const MAX_PORT = 65_535;

export type PortName = keyof typeof DEFAULT_PORTS;

export interface DevSettings {
  readonly ports: Readonly<Record<PortName, number>>;
  /** Name of the Docker Compose project: systems with different names do not touch each other. */
  readonly project: string;
  /** Of the owner of the database. It has a password in it, so it must not be printed. */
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

function readDatabaseHost(environment: NodeJS.ProcessEnv): string {
  const host = environment['DATABASE_HOST'] || DEFAULT_DATABASE_HOST;
  if (!HOST_NAME.test(host)) throw new Error('DATABASE_HOST: нужно имя компьютера или его адрес IPv4, без протокола и порта.');
  return host;
}

function readOwnerPassword(environment: NodeJS.ProcessEnv): string {
  const password = environment['DATABASE_OWNER_PASSWORD'] || DEFAULT_OWNER_PASSWORD;
  if (!PRINTABLE_ASCII.test(password)) {
    throw new Error('DATABASE_OWNER_PASSWORD: пароль может состоять только из латинских букв, цифр и знаков.');
  }
  return password;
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
    databaseUrl: `postgres://rms:${encodeURIComponent(readOwnerPassword(environment))}@${readDatabaseHost(environment)}:${ports.DATABASE_PORT}/rms`,
  };
}

/** Where people open RMS, without a path. Without the setting it is the page of "pnpm dev". */
export function readPageAddress(environment: NodeJS.ProcessEnv): string {
  try {
    return readAddress(environment) ?? `http://${PAGE_HOST}:${readPort('WEB_PORT', environment)}`;
  } catch (error) {
    if (!environment['RMS_ADDRESS']) throw error;
    throw new Error('RMS_ADDRESS: нужен адрес страницы с http:// или https:// и без пути, например https://rms.devisfun.ru.', { cause: error });
  }
}

/** Adds the variables of `.env`, if there is one. Variables that are already set win. */
export function loadEnvironmentFile(): void {
  const file = `${REPOSITORY_ROOT}.env`;
  if (existsSync(file)) process.loadEnvFile(file);
}
