import { PgBoss } from 'pg-boss';

const QUEUE_SCHEMA = 'pgboss';
const CONNECT_TIMEOUT_MS = 1_500;
const STOP_TIMEOUT_MS = 3_000;

export interface Queue {
  stop(): Promise<void>;
}

export interface QueueOptions {
  readonly databaseUrl: string;
  /** The queue keeps working after an error and reconnects by itself. */
  readonly onError: (error: Error) => void;
}

/** Background jobs. They live in the same database but use their own connections: a long job must not block the API. */
export async function startQueue({ databaseUrl, onError }: QueueOptions): Promise<Queue> {
  const boss = new PgBoss({
    connectionString: databaseUrl,
    schema: QUEUE_SCHEMA,
    // A migration has made it: the role of the server may not create schemas.
    createSchema: false,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  boss.on('error', onError);
  await boss.start();
  return { stop: () => boss.stop({ timeout: STOP_TIMEOUT_MS }) };
}
