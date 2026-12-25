const DAY_MS = 86_400_000;
/** Late sales and corrections of the last days still get in. */
const DAYS_BACK = 7;
/** What a new RMS needs to compare a day with the same days before, .scratch/data/spec.md. */
const DAYS_OF_FIRST_LOAD = 56;

/** From when on the shifts are asked about. An absence of RMS, however long, leaves no hole. `asksAgainSince` may be earlier. */
export function firstMomentToAskAbout(lastSuccessAt: string | undefined, now: number, asksAgainSince?: string): string {
  const start =
    lastSuccessAt === undefined
      ? now - DAYS_OF_FIRST_LOAD * DAY_MS
      : Math.min(now, Date.parse(lastSuccessAt)) - DAYS_BACK * DAY_MS;
  return new Date(asksAgainSince === undefined ? start : Math.min(start, Date.parse(asksAgainSince))).toISOString();
}
