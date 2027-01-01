import { isIP } from 'node:net';

import { z } from 'zod';

const MAX_PORT = 65_535;
/** Only this machine can reach it, unless somebody says otherwise. */
const DEFAULT_HOST = '127.0.0.1';
const HOST_NAME = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/i;
/** A commit of `main`. */
const FULL_COMMIT = /^[0-9a-f]{40}$/;

/** A timer of Node cannot wait longer than 24 days, and a day is already too long for an exchange. */
const MAX_PAUSE_SECONDS = 86_400;

function isTimeZone(name: string): boolean {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone !== '';
  } catch {
    // This is how Intl says that it does not know the name.
    return false;
  }
}

/** Only the protocol, the host and the port: the module of the till adds the paths, and the login goes separately. */
function isBareAddress(address: string): boolean {
  const { origin, href } = new URL(address);
  return href === `${origin}/`;
}

/** A name or an address of a machine and nothing else: neither a protocol nor a port. */
export function isHost(text: string): boolean {
  return isIP(text) !== 0 || HOST_NAME.test(text);
}

const wholeNumber = z.string().regex(/^\d+$/).transform(Number);
const pauseSchema = wholeNumber.pipe(z.int().min(1).max(MAX_PAUSE_SECONDS));

const serverSchema = z.object({
  HOST: z.string().refine(isHost),
  PORT: wholeNumber.pipe(z.int().min(1).max(MAX_PORT)),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

const addressSchema = z.object({
  RMS_ADDRESS: z
    .url({ protocol: /^https?$/, abort: true })
    .refine(isBareAddress)
    .transform((address) => new URL(address).origin),
});

const versionSchema = z.object({
  RMS_VERSION: z.string().regex(FULL_COMMIT),
  // Only UTC, the letter Z at the end.
  RMS_VERSION_TIME: z.iso.datetime(),
});

const tillSchema = z.object({
  TILL_URL: z
    .url({ protocol: /^https?$/, abort: true })
    .refine(isBareAddress)
    .transform((address) => new URL(address).origin),
  TILL_LOGIN: z.string().min(1),
  TILL_PASSWORD: z.string().min(1),
  TILL_TIME_ZONE: z.string().refine(isTimeZone),
  TILL_POLL_SECONDS: pauseSchema,
  TILL_RETRY_SECONDS: pauseSchema,
});

export interface ServerSettings {
  /** Where the server listens. */
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string;
}

/** Which commit of `main` works here and when it was made, ISO 8601 in UTC. */
export interface Version {
  readonly number: string;
  readonly time: string;
}

export interface TillSettings {
  /** Without a path. */
  readonly url: string;
  readonly login: string;
  readonly password: string;
  /** Of the place where the till stands. */
  readonly timeZone: string;
  /** The pause after a success and after a failure. */
  readonly pollSeconds: number;
  readonly retrySeconds: number;
}

function readEnvironment<T>(schema: z.ZodType<T>, environment: NodeJS.ProcessEnv): T {
  const { success, data, error } = schema.safeParse(environment);
  if (success) return data;
  // Only the names: a value may contain a password.
  const names = [...new Set(error.issues.map((issue) => String(issue.path[0])))];
  throw new Error(`Missing or wrong environment variables: ${names.join(', ')}`);
}

/** The other defaults live in `scripts/settings.ts`: a server started any other way has to be told its port and its database. */
export function readServerSettings(environment: NodeJS.ProcessEnv): ServerSettings {
  const data = readEnvironment(serverSchema, { ...environment, HOST: environment['HOST'] || DEFAULT_HOST });
  return { host: data.HOST, port: data.PORT, databaseUrl: data.DATABASE_URL };
}

/**
 * Where people open RMS, without a path. Undefined if nobody has said it: `pnpm dev` always does. Over HTTPS the cookie of a
 * session goes nowhere else.
 */
export function readAddress(environment: NodeJS.ProcessEnv): string | undefined {
  return environment['RMS_ADDRESS'] ? readEnvironment(addressSchema, environment).RMS_ADDRESS : undefined;
}

/** The image brings both variables. In development there is neither, and half of a version is a mistake. */
export function readVersion(environment: NodeJS.ProcessEnv): Version | undefined {
  if (!environment['RMS_VERSION'] && !environment['RMS_VERSION_TIME']) return undefined;
  const data = readEnvironment(versionSchema, environment);
  return { number: data.RMS_VERSION, time: new Date(data.RMS_VERSION_TIME).toISOString() };
}

/** The defaults live in `scripts/till-variables.ts`. */
export function readTillSettings(environment: NodeJS.ProcessEnv): TillSettings {
  const data = readEnvironment(tillSchema, environment);
  return {
    url: data.TILL_URL,
    login: data.TILL_LOGIN,
    password: data.TILL_PASSWORD,
    timeZone: data.TILL_TIME_ZONE,
    pollSeconds: data.TILL_POLL_SECONDS,
    retrySeconds: data.TILL_RETRY_SECONDS,
  };
}
