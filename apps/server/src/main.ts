import { buildApp } from './app.ts';
import { createDayStart, createVenueDay } from './calendar-day.ts';
import { openDatabase } from './database/database.ts';
import { createIikoTill } from './iiko/iiko-till.ts';
import { createLoggerOptions } from './logging.ts';
import { createMorningReader } from './morning/morning-reader.ts';
import { createTargetRecorder } from './morning/target-store.ts';
import { createVenueDayReader } from './morning/venue-day-reader.ts';
import { createOrderReader } from './purchases/order-reader.ts';
import { createOrderRecorder } from './purchases/order-store.ts';
import { createPriceRecorder } from './purchases/price-store.ts';
import { createSupplierReader } from './purchases/supplier-reader.ts';
import { startQueue } from './queue.ts';
import { createDishReader } from './recipes/dish-reader.ts';
import { createPreparationReader } from './recipes/preparation-reader.ts';
import { createRecipeRecorder } from './recipes/recipe-store.ts';
import { createCostingStore } from './sales/costing-store.ts';
import { createShiftReader } from './sales/shift-reader.ts';
import { startWriteOff, type WriteOff } from './sales/write-off.ts';
import { readAddress, readServerSettings, readTillSettings, readVersion } from './settings.ts';
import { createReviewRecorder } from './shortages/review-store.ts';
import { createShortageReader } from './shortages/shortage-reader.ts';
import { createCookingRecorder } from './stock/cooking-store.ts';
import { createPriceCorrector } from './stock/correction-store.ts';
import { createCountReader } from './stock/count-reader.ts';
import { createCountRecorder } from './stock/count-store.ts';
import { createDocumentReader } from './stock/document-reader.ts';
import { createDocumentRecorder, type RecorderOptions } from './stock/document-store.ts';
import { createStockReader } from './stock/stock-store.ts';
import { createStructureReader } from './structure/structure-reader.ts';
import { createStructureEditor } from './structure/structure-store.ts';
import { type Exchange, NOT_ASKED_YET, startExchange } from './till/exchange.ts';
import { createShiftStore } from './till/shift-store.ts';
import { createRiseReviewRecorder } from './to-deal-with/rise-review-store.ts';
import { createToDealWithReader } from './to-deal-with/to-deal-with-reader.ts';
import { createInvitationStore } from './users/invitation-store.ts';
import { createPasswordQueue } from './users/password-queue.ts';
import { createPersonEditor } from './users/person-store.ts';
import { createSessionStore } from './users/session-store.ts';
import { createUserReader } from './users/user-reader.ts';

/** Every password takes a core and 32 MiB for a tenth of a second. Whoever comes while so many wait already is told to come again. */
const PASSWORDS = { atOnce: 2, mostWaiting: 100 };
/** The database may hang while the server is stopping, and there may be nobody left to kill the server. */
const STOP_LIMIT_MS = 5_000;

// "pnpm dev" keeps this channel open: when it is killed, the server must not stay behind on its port. Before anything
// slow: until the server is ready there is nothing to close. If the parent was gone even earlier, while the modules
// were loading, the event is lost and only the state tells about it.
let endWithParent = (): void => process.exit(1);
process.once('disconnect', () => endWithParent());
if (process.connected === false) endWithParent();

const { host, port, databaseUrl } = readServerSettings(process.env);
const version = readVersion(process.env);
const isSecure = readAddress(process.env)?.startsWith('https:') ?? false;
const { pollSeconds, retrySeconds, ...tillAccess } = readTillSettings(process.env);
const database = openDatabase({
  url: databaseUrl,
  onConnectionLost: (error) => app.log.warn({ err: error }, 'lost a connection to the database'),
});
const recording: RecorderOptions = {
  ...database,
  onUselessState: (state) => app.log.warn(state, 'a kept state is of no use, the warehouse is calculated from its first document'),
};
const dayOf = createVenueDay(tillAccess.timeZone);
const ofDays = { ...database, dayOf, startOf: createDayStart(tillAccess.timeZone) };
const store = createShiftStore(database);
const reader = createShiftReader(database);
const recordRecipe = createRecipeRecorder(database);
const signingIn = { ...database, inTurn: createPasswordQueue(PASSWORDS) };
let writeOff: WriteOff | undefined;
let exchange: Exchange | undefined;
const readExchangeReport = () => exchange?.report ?? NOT_ASKED_YET;
const app = await buildApp({
  logger: createLoggerOptions(),
  readDatabaseTime: () => database.readTime(),
  version,
  shifts: { readShifts: () => reader.readShifts(), readExchangeReport },
  shift: reader,
  menu: { readDishes: createDishReader({ ...database, dayOf }) },
  people: { ...createSessionStore(signingIn), ...createInvitationStore(signingIn), ...createPersonEditor(database), isSecure },
  stock: {
    readUsers: createUserReader(database),
    reader: createStockReader(database),
    recordDocument: createDocumentRecorder(recording),
    kitchen: {
      readPreparations: createPreparationReader({ ...database, dayOf }),
      recordRecipe: async (recipe) => {
        const outcome = await recordRecipe(recipe);
        // What the dish has cost since is another number now.
        writeOff?.wake();
        return outcome;
      },
      recordCooking: createCookingRecorder({ ...recording, dayOf }),
      correctPrices: createPriceCorrector(recording),
      readDocument: createDocumentReader(database),
    },
    purchases: {
      ...createOrderReader(database),
      readSuppliers: createSupplierReader({ ...database, dayOf }),
      recordAgreedPrice: createPriceRecorder(database),
      recordOrder: createOrderRecorder({ ...database, dayOf }),
    },
    counts: { ...createCountReader(database), recordCount: createCountRecorder(recording) },
    morning: { readMorning: createMorningReader(ofDays), ...createVenueDayReader(ofDays), readExchangeReport, recordTarget: createTargetRecorder(ofDays) },
    shortages: { readShortages: createShortageReader(database), recordReview: createReviewRecorder(database) },
    toDealWith: { readToDealWith: createToDealWithReader(ofDays), recordRiseReview: createRiseReviewRecorder(ofDays) },
    structure: { readStructure: createStructureReader(ofDays), ...createStructureEditor(ofDays) },
  },
});
const queue = await startQueue({
  databaseUrl,
  onError: (error) => app.log.error({ err: error }, 'the queue reported an error'),
});
await app.listen({ host, port });
// Apart from the exchange: a stock that is busy or cannot be written keeps no shift from being saved.
writeOff = startWriteOff({
  store: createCostingStore({ ...database, onUselessState: recording.onUselessState }),
  idleSeconds: pollSeconds,
  log: app.log,
});
// Only now: if the port is taken, the till must not be left with a place that nobody gives back.
exchange = startExchange({
  till: createIikoTill({
    ...tillAccess,
    request: fetch,
    onPlaceLost: (error) => app.log.warn({ err: error }, 'could not log out of the till, its place is taken until the next visit'),
  }),
  store: {
    ...store,
    save: async (answer) => {
      const result = await store.save(answer);
      writeOff?.wake();
      return result;
    },
  },
  pollSeconds,
  retrySeconds,
  log: app.log,
});

let isStopping = false;
async function stop(reason: string): Promise<void> {
  if (isStopping) return;
  isStopping = true;
  app.log.info({ reason }, 'stopping');
  // At once: the till gets its place back even if the rest does not stop in time.
  await Promise.all([exchange?.stop(), writeOff?.stop(), app.close()]);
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
