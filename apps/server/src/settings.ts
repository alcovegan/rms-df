import { z } from 'zod';

const MAX_PORT = 65_535;

const environmentSchema = z.object({
  PORT: z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(MAX_PORT)),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

export interface ServerSettings {
  readonly port: number;
  readonly databaseUrl: string;
}

/** The defaults live in `scripts/settings.ts`: a server started any other way has to be told where it works. */
export function readServerSettings(environment: NodeJS.ProcessEnv): ServerSettings {
  const { success, data, error } = environmentSchema.safeParse(environment);
  if (!success) {
    // Only the names: a value may contain a password.
    const names = [...new Set(error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Missing or wrong environment variables: ${names.join(', ')}`);
  }
  return { port: data.PORT, databaseUrl: data.DATABASE_URL };
}
