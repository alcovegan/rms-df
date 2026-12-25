/** Where the sales of a shift take from: a warehouse, or nowhere as long as nobody knows its point of sale. */
export type Place = string | null;

export interface CostingStore {
  /** Finds the shifts that were calculated with other recipes, matches or points of sale than there are now. */
  readonly noticeNewFacts: () => Promise<void>;
  /** Where there are shifts that are not calculated as they are now. */
  readonly findPlaces: () => Promise<readonly Place[]>;
  /** Writes these shifts off there and calculates the warehouse. All of it is kept, or nothing. */
  readonly cost: (place: Place) => Promise<void>;
  /** Warehouses with a long history that would have to be calculated from their first document. */
  readonly findWithoutStates: () => Promise<readonly string[]>;
  readonly makeStates: (warehouseId: string) => Promise<void>;
}

interface Log {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
}

export interface WriteOffOptions {
  readonly store: CostingStore;
  /** After so many seconds it looks around by itself, even if nobody has called. */
  readonly idleSeconds: number;
  readonly log: Log;
}

export interface WriteOff {
  /** There may be something new. Returns at once. */
  wake(): void;
  /** Lets the work that is going on come to its end. */
  stop(): Promise<void>;
}

/** One that has to wait for its turn does not hold up the others. */
const PLACES_AT_ONCE = 3;
/** A shift that changes its warehouse takes two rounds. More only come if the till is faster than we are. */
const MOST_ROUNDS = 10;
const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 10_000;

/** Ends after the time, or as soon as the signal says so. */
function pause(durationMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const end = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', end);
      resolve();
    };
    const timer = setTimeout(end, durationMs);
    signal.addEventListener('abort', end);
    if (signal.aborted) end();
  });
}

/**
 * Writes off what shifts have sold, in the background and apart from the exchange: a stock that cannot be written keeps
 * nobody from saving a shift. What is left to do stands in the database and not here, so a crash forgets nothing.
 */
export function startWriteOff({ store, idleSeconds, log }: WriteOffOptions): WriteOff {
  const stopping = new AbortController();
  let calling = new AbortController();
  let failures = 0;
  let areStatesMade = false;

  /** Returns the places that did not work. */
  async function costAll(places: readonly Place[]): Promise<Place[]> {
    const waiting = [...places];
    const failed: Place[] = [];
    const work = async (): Promise<void> => {
      for (let place = waiting.shift(); place !== undefined && !stopping.signal.aborted; place = waiting.shift()) {
        try {
          await store.cost(place);
        } catch (error) {
          failed.push(place);
          log.warn({ err: error, warehouseId: place }, 'could not write off what was sold, it is tried again soon');
        }
      }
    };
    await Promise.all(Array.from({ length: PLACES_AT_ONCE }, work));
    return failed;
  }

  /** Whether everything is done. */
  async function lookAround(): Promise<boolean> {
    await store.noticeNewFacts();
    const failed = new Set<Place>();
    for (let round = 0; round < MOST_ROUNDS && !stopping.signal.aborted; round += 1) {
      const places = (await store.findPlaces()).filter((place) => !failed.has(place));
      if (places.length === 0) return failed.size === 0;
      for (const place of await costAll(places)) failed.add(place);
    }
    return false;
  }

  /** Only after a start: from then on every change keeps the states of its warehouse. */
  async function makeStates(): Promise<void> {
    const warehouseIds = await store.findWithoutStates();
    for (const warehouseId of warehouseIds) {
      if (stopping.signal.aborted) return;
      await store.makeStates(warehouseId).catch((error: unknown) => {
        // The numbers are right without them too, only the next document takes longer.
        log.warn({ err: error, warehouseId }, 'could not make the states of a warehouse');
      });
    }
    areStatesMade = true;
    if (warehouseIds.length > 0) log.info({ warehouses: warehouseIds.length }, 'the states of warehouses with a long history are made');
  }

  async function run(): Promise<void> {
    while (!stopping.signal.aborted) {
      calling = new AbortController();
      let isDone = false;
      try {
        isDone = await lookAround();
        if (!areStatesMade) await makeStates();
      } catch (error) {
        log.warn({ err: error }, 'could not look for shifts to write off');
      }
      failures = isDone ? 0 : failures + 1;
      const pauseMs = isDone ? idleSeconds * 1_000 : Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), LONGEST_RETRY_MS);
      await pause(pauseMs, AbortSignal.any([calling.signal, stopping.signal]));
    }
  }
  const finished = run();

  return {
    wake: () => calling.abort(),
    stop() {
      stopping.abort();
      return finished;
    },
  };
}
