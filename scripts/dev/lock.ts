import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SQLITE_BUSY = 5;
/** Several starts at the same moment get in each other's way for a while. Without waiting all of them may give up. */
const CONTENTION_MS = 500;

/** Without a reference the garbage collector would close the database, and the lock would be gone. */
const held = new Set<DatabaseSync>();

function readOwner(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    // The owner has the lock but has not signed it yet.
    return undefined;
  }
}

/**
 * Lets only one "pnpm dev" work with a project: two at once would take the container away from each other. Returns
 * the function that gives the lock back.
 *
 * An exclusive transaction of SQLite is used as a lock because the operating system itself ends it together with the
 * process, also after `kill -9`. With a file that holds a number, two starts could both decide that it is out of date.
 * The database stays empty and its file stays in the temporary folder: removing it would let in a second owner.
 */
export function takeLock(project: string): () => void {
  const file = join(tmpdir(), `rms-dev-${project}.lock`);
  const signature = `${file}.pid`;
  const lock = new DatabaseSync(file, { timeout: CONTENTION_MS });
  try {
    lock.exec('BEGIN EXCLUSIVE');
  } catch (error) {
    lock.close();
    if (!(error instanceof Error && 'errcode' in error && error.errcode === SQLITE_BUSY)) throw error;
    throw new Error(describeOwner(project, readOwner(signature)), { cause: error });
  }
  held.add(lock);
  writeFileSync(signature, String(process.pid));
  return () => {
    rmSync(signature, { force: true });
    lock.close();
    held.delete(lock);
  };
}

export function describeOwner(project: string, pid: number | string | undefined): string {
  const who = pid === undefined ? '' : `, процесс ${pid}`;
  return (
    `Система «${project}» уже запущена${who}. ` +
    'Остановите её или задайте второй системе другие порты и COMPOSE_PROJECT_NAME.'
  );
}
