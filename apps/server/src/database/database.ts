import { Pool, type QueryConfig } from 'pg';

/** Together they keep an answer about a hanging database within the five seconds of the contract. */
const CONNECT_TIMEOUT_MS = 1_500;
const STATUS_QUERY_TIMEOUT_MS = 1_500;

/** `pg` reads this option of a single query, but its type declarations do not know it. */
type LimitedQuery = QueryConfig & { readonly query_timeout: number };

const CURRENT_TIME: LimitedQuery = {
  // Text, not a Date: the value then never touches the clock or the time zone of the server.
  text: `select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "databaseTime"`,
  query_timeout: STATUS_QUERY_TIMEOUT_MS,
};

export interface Database {
  readTime(): Promise<string>;
  close(): Promise<void>;
}

export interface DatabaseOptions {
  readonly url: string;
  /** Called when an idle connection breaks. The pool replaces it by itself. */
  readonly onConnectionLost: (error: Error) => void;
}

export function openDatabase({ url, onConnectionLost }: DatabaseOptions): Database {
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
  // Without a listener a restart of the database would end the whole server process.
  pool.on('error', onConnectionLost);

  return {
    async readTime() {
      const { rows } = await pool.query<{ databaseTime: string }>(CURRENT_TIME);
      const [row] = rows;
      if (!row) throw new Error('The database returned no time');
      return row.databaseTime;
    },
    close: () => pool.end(),
  };
}
