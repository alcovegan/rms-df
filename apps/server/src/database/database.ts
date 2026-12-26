import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';

/** Together they keep an answer about a hanging database within the five seconds of the contract. */
const CONNECT_TIMEOUT_MS = 1_500;
/** Documents of one warehouse wait for each other. While they do, the questions of the API need connections too. */
const RECORDING_CONNECTIONS = 5;
const API_QUERY_TIMEOUT_MS = 1_500;
/** A little less: PostgreSQL has to stop waiting for a turn itself. It does not notice that nobody listens any more. */
const RECORDING_LOCK_TIMEOUT_MS = 1_400;
/** Less again: whoever came at the same time would otherwise get the connection that is free then, and wait twice. */
const RECORDING_CONNECT_TIMEOUT_MS = 1_300;
/** Nobody waits for the background work, but it must notice a database that hangs. */
const BACKGROUND_QUERY_TIMEOUT_MS = 10_000;

/** Every one of them writes off the sales of another warehouse. */
const COSTING_CONNECTIONS = 3;
/** Whoever holds the warehouse for longer is not waited for: the others come first, and this one is tried again. */
const COSTING_LOCK_TIMEOUT_MS = 2_000;

/** Names of columns are written `tillShiftId` in the code and `till_shift_id` in the database. */
const NAMING = { casing: 'snake_case' } as const;

// Text, not a Date: the value then never touches the clock or the time zone of the server.
const CURRENT_TIME = `select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "databaseTime"`;

/** The clock of the database, ISO 8601 in UTC. In a transaction it goes on as well. */
export async function readClock(database: Pick<NodePgDatabase, 'execute'>): Promise<string> {
  const { rows } = await database.execute<{ databaseTime: string }>(sql.raw(CURRENT_TIME));
  const [row] = rows;
  if (!row) throw new Error('The database returned no time');
  return row.databaseTime;
}

export interface Database {
  readTime(): Promise<string>;
  /** For questions of the API. Every one of them is short, otherwise it fails. */
  readonly api: NodePgDatabase;
  /** For background work, on a connection of its own: it must not hold up the API. All of the work is kept, or nothing. */
  inTransaction<T>(work: (transaction: NodePgDatabase) => Promise<T>): Promise<T>;
  /**
   * For a document that somebody records and waits for. As short as a question, and all of it is kept, or nothing. If it
   * rejects, nobody knows whether the document is there: the answer to the commit may be the one that got lost.
   */
  inShortTransaction<T>(work: (transaction: NodePgDatabase) => Promise<T>): Promise<T>;
  /** For what follows from the sales of the till. The exchange with it must not wait for that, so it has other connections. */
  inCostingTransaction<T>(work: (transaction: NodePgDatabase) => Promise<T>): Promise<T>;
  /** For an answer of the API that is put together from several questions: all of them see the same moment. Only reads. */
  inSnapshot<T>(work: (transaction: NodePgDatabase) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  readonly url: string;
  /** Called when a connection breaks, idle or between two statements of a transaction. The pool replaces it by itself. */
  readonly onConnectionLost: (error: Error) => void;
}

async function runTransaction<T>(
  pool: Pool,
  onConnectionLost: DatabaseOptions['onConnectionLost'],
  work: (transaction: NodePgDatabase) => Promise<T>,
  begin = 'begin',
): Promise<T> {
  const client = await pool.connect();
  // The pool listens only to idle connections. Without a listener a connection that breaks between two statements would end
  // the whole server process. The work learns of it from its next statement.
  client.on('error', onConnectionLost);
  try {
    await client.query(begin);
    const result = await work(drizzle(client, NAMING));
    await client.query('commit');
    client.release();
    return result;
  } catch (error) {
    // Without a rollback: a database that hangs would not answer it either. It rolls back when the connection ends.
    client.release(true);
    throw error;
  } finally {
    // From its release on the pool listens again.
    client.off('error', onConnectionLost);
  }
}

export function openDatabase({ url, onConnectionLost }: DatabaseOptions): Database {
  const openPool = (limits: Pick<PoolConfig, 'max' | 'connectionTimeoutMillis' | 'query_timeout' | 'lock_timeout'>): Pool => {
    const pool = new Pool({ connectionString: url, connectionTimeoutMillis: CONNECT_TIMEOUT_MS, ...limits });
    // Without a listener a restart of the database would end the whole server process.
    pool.on('error', onConnectionLost);
    return pool;
  };
  const apiPool = openPool({ query_timeout: API_QUERY_TIMEOUT_MS });
  const recordingPool = openPool({
    max: RECORDING_CONNECTIONS,
    connectionTimeoutMillis: RECORDING_CONNECT_TIMEOUT_MS,
    query_timeout: API_QUERY_TIMEOUT_MS,
    lock_timeout: RECORDING_LOCK_TIMEOUT_MS,
  });
  const backgroundPool = openPool({ max: 1, query_timeout: BACKGROUND_QUERY_TIMEOUT_MS });
  const costingPool = openPool({ max: COSTING_CONNECTIONS, query_timeout: BACKGROUND_QUERY_TIMEOUT_MS, lock_timeout: COSTING_LOCK_TIMEOUT_MS });

  const api = drizzle(apiPool, NAMING);
  return {
    readTime: () => readClock(api),
    api,
    inTransaction: (work) => runTransaction(backgroundPool, onConnectionLost, work),
    inShortTransaction: (work) => runTransaction(recordingPool, onConnectionLost, work),
    inCostingTransaction: (work) => runTransaction(costingPool, onConnectionLost, work),
    inSnapshot: (work) => runTransaction(apiPool, onConnectionLost, work, 'begin isolation level repeatable read read only'),
    async close() {
      await Promise.all([apiPool.end(), recordingPool.end(), backgroundPool.end(), costingPool.end()]);
    },
  };
}
