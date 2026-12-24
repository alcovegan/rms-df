import { buildApp } from './app.ts';
import { openDatabase } from './database/database.ts';
import { createLoggerOptions } from './logging.ts';
import { startQueue } from './queue.ts';
import { readServerSettings } from './settings.ts';

/** The system is reachable only from this machine. */
const HOST = '127.0.0.1';
/** The database may hang while the server is stopping, and there may be nobody left to kill the server. */
const STOP_LIMIT_MS = 5_000;

// "pnpm dev" keeps this channel open: when it is killed, the server must not stay behind on its port. Before anything
// slow: until the server is ready there is nothing to close. If the parent was gone even earlier, while the modules
// were loading, the event is lost and only the state tells about it.
let endWithParent = (): void => process.exit(1);
process.once('disconnect', () => endWithParent());
if (process.connected === false) endWithParent();

const { port, databaseUrl } = readServerSettings(process.env);
const database = openDatabase({
  url: databaseUrl,
  onConnectionLost: (error) => app.log.warn({ err: error }, 'lost a connection to the database'),
});
const app = await buildApp({ logger: createLoggerOptions(), readDatabaseTime: () => database.readTime() });
const queue = await startQueue({
  databaseUrl,
  onError: (error) => app.log.error({ err: error }, 'the queue reported an error'),
});
await app.listen({ host: HOST, port });

let isStopping = false;
async function stop(reason: string): Promise<void> {
  if (isStopping) return;
  isStopping = true;
  app.log.info({ reason }, 'stopping');
  await app.close();
  await queue.stop();
  await database.close();
}

function stopAndExit(reason: string): void {
  setTimeout(() => process.exit(1), STOP_LIMIT_MS).unref();
  stop(reason).then(
    () => process.exit(0),
    (error: unknown) => {
      app.log.error({ err: error }, 'could not stop cleanly');
      process.exit(1);
    },
  );
}

process.on('SIGINT', () => stopAndExit('SIGINT'));
process.on('SIGTERM', () => stopAndExit('SIGTERM'));
endWithParent = () => stopAndExit('the parent process is gone');
