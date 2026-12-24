import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { lines } from './commands.js';

interface InstantLike {
  add(duration: { milliseconds: number }): InstantLike;
  toZonedDateTimeISO(timeZone: string): ZonedLike;
}
interface ZonedLike {
  toPlainDateTime(): unknown;
  toPlainDate(): unknown;
  toPlainTime(): unknown;
}
interface TemporalNowLike {
  instant(): InstantLike;
  timeZoneId(): string;
  zonedDateTimeISO(timeZone?: string): ZonedLike;
  plainDateTimeISO(timeZone?: string): unknown;
  plainDateISO(timeZone?: string): unknown;
  plainTimeISO(timeZone?: string): unknown;
}

/**
 * Moves the wall clock of the current JavaScript world; timers keep their pace. The function is also sent as source
 * text to the browser and to the processes of the system, so it must not use anything from this module.
 */
export function shiftClock(offsetMs: number): void {
  const RealDate = Date;
  const now = () => RealDate.now() + offsetMs;
  const ShiftedDate = new Proxy(RealDate, {
    construct: (target, args, newTarget) => Reflect.construct(target, args.length === 0 ? [now()] : args, newTarget),
    apply: () => new RealDate(now()).toString(),
    get: (target, property) => (property === 'now' ? now : Reflect.get(target, property)),
  });
  Object.defineProperty(RealDate.prototype, 'constructor', { value: ShiftedDate, writable: true, configurable: true });
  Object.defineProperty(globalThis, 'Date', { value: ShiftedDate, writable: true, configurable: true });

  const temporal: { Now: TemporalNowLike } | undefined = Reflect.get(globalThis, 'Temporal');
  if (!temporal) return;
  const clock = temporal.Now;
  const realInstant = clock.instant.bind(clock);
  const zoned = (timeZone = clock.timeZoneId()) => clock.instant().toZonedDateTimeISO(timeZone);
  clock.instant = () => realInstant().add({ milliseconds: offsetMs });
  clock.zonedDateTimeISO = zoned;
  clock.plainDateTimeISO = (timeZone) => zoned(timeZone).toPlainDateTime();
  clock.plainDateISO = (timeZone) => zoned(timeZone).toPlainDate();
  clock.plainTimeISO = (timeZone) => zoned(timeZone).toPlainTime();
}

export interface ShiftedNodeClock {
  /** Value of NODE_OPTIONS that moves the clock of every Node process started with it. */
  readonly nodeOptions: string;
  /** Processes whose clock was really moved. */
  shiftedPids(): number[];
  remove(): void;
}

/**
 * The database runs in a container and keeps the real time, while all Node processes of the system live in another
 * hour. A time taken from the web server instead of the database is then off by the whole offset.
 */
export function prepareShiftedNodeClock(offsetMs: number): ShiftedNodeClock {
  const directory = mkdtempSync(join(tmpdir(), 'rms-scenario-clock-'));
  const pidFile = join(directory, 'pids.txt');
  const moduleFile = join(directory, 'shift-clock.mjs');
  writeFileSync(pidFile, '');
  writeFileSync(
    moduleFile,
    [
      `import { appendFileSync } from 'node:fs';`,
      `(${shiftClock.toString()})(${offsetMs});`,
      `appendFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n');`,
    ].join('\n'),
  );
  return {
    nodeOptions: `--import=${pathToFileURL(moduleFile).href}`,
    shiftedPids: () => lines(readFileSync(pidFile, 'utf8')).map(Number),
    remove: () => rmSync(directory, { recursive: true, force: true }),
  };
}
