import { z } from 'zod';

const MAX_PORT = 65_535;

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

const wholeNumber = z.string().regex(/^\d+$/).transform(Number);
const pauseSchema = wholeNumber.pipe(z.int().min(1).max(MAX_PAUSE_SECONDS));

const serverSchema = z.object({
  PORT: wholeNumber.pipe(z.int().min(1).max(MAX_PORT)),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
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
  readonly port: number;
  readonly databaseUrl: string;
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

/** The defaults live in `scripts/settings.ts`: a server started any other way has to be told where it works. */
export function readServerSettings(environment: NodeJS.ProcessEnv): ServerSettings {
  const data = readEnvironment(serverSchema, environment);
  return { port: data.PORT, databaseUrl: data.DATABASE_URL };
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
