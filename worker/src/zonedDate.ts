/**
 * The user's clock, for code that reads local time from `Date`.
 *
 * packages/core asks `Date` what day and hour it is, which on a device means
 * the user's own zone. A Worker runs in UTC and can't change that, so
 * `runInZone` puts a `Date` in place whose local side (getHours, setMinutes,
 * `new Date("2026-09-21T00:00:00")`…) is the given IANA zone, and whose "now"
 * is the run's. Only for synchronous work: nothing else can run meanwhile, and
 * the real `Date` is back before it returns.
 *
 * tests/zonedDate.test.mjs holds it to the engine's own Date in each zone.
 */

const RealDate = Date;

const DAY_MS = 86_400_000;
/** No zone changes its clock twice within this, so one look at each end will do. */
const SPAN_MS = 7 * DAY_MS;

/** ms to add to UTC for local time, at an instant. */
type OffsetAt = (ms: number) => number;

function readOffset(format: Intl.DateTimeFormat, ms: number): number {
  const part: Record<string, number> = {};
  for (const p of format.formatToParts(ms)) if (p.type !== "literal") part[p.type] = Number(p.value);
  return RealDate.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) - Math.floor(ms / 1000) * 1000;
}

/**
 * Asking Intl is slow and a schedule holds thousands of timestamps, so each
 * week is looked up once: its offset, or the two on either side of the change.
 */
function offsetsOf(timeZone: string): OffsetAt {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  });
  const spans = new Map<number, { before: number; after: number; changeAt: number }>();
  return (ms) => {
    if (!Number.isFinite(ms)) return 0;
    const index = Math.floor(ms / SPAN_MS);
    let span = spans.get(index);
    if (!span) {
      let low = index * SPAN_MS;
      let high = low + SPAN_MS;
      const before = readOffset(format, low);
      const after = readOffset(format, high);
      if (before !== after) {
        while (high - low > 1000) {
          const middle = Math.floor((low + high) / 2000) * 1000;
          if (readOffset(format, middle) === before) low = middle;
          else high = middle;
        }
      }
      span = { before, after, changeAt: high };
      spans.set(index, span);
    }
    return ms < span.changeAt ? span.before : span.after;
  };
}

interface Zone { name: string; offsetAt: OffsetAt }

const zones = new Map<string, Zone>();

function zoneOf(timeZone: string): Zone {
  let zone = zones.get(timeZone);
  if (!zone) {
    try {
      zone = { name: timeZone, offsetAt: offsetsOf(timeZone) };
    } catch {
      zone = { name: "UTC", offsetAt: () => 0 }; // not a zone this runtime knows
    }
    zones.set(timeZone, zone);
  }
  return zone;
}

/**
 * The instant a local time names ("wall" is that time written as if UTC). As in
 * JavaScript's own Date, a time the clock skips or repeats is read with the
 * offset from before the change.
 */
function instantOf(wall: number, offsetAt: OffsetAt): number {
  const before = offsetAt(wall - DAY_MS);
  const early = wall - before;
  if (offsetAt(early) === before) return early;
  const late = wall - offsetAt(wall + DAY_MS);
  return offsetAt(late) === wall - late ? late : early;
}

/** Date and time with no zone, which Date reads as local. */
const LOCAL_ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/;

function zonedDate({ name: timeZone, offsetAt }: Zone, nowMs: number): DateConstructor {
  const parse = (text: string) => (LOCAL_ISO.test(text) ? instantOf(RealDate.parse(`${text}Z`), offsetAt) : RealDate.parse(text));
  const resolve = (args: unknown[]): number => {
    if (args.length === 0) return nowMs;
    if (args.length > 1) return instantOf(RealDate.UTC(...(args as [number, number])), offsetAt);
    const [value] = args;
    if (value instanceof RealDate) return value.getTime();
    return typeof value === "string" ? parse(value) : Number(value);
  };

  class ZonedDate extends RealDate {
    constructor(...args: unknown[]) {
      super(resolve(args));
    }
    static now() { return nowMs; }
    static parse(text: string) { return parse(text); }

    /** This instant's local time, written as if UTC. */
    private wall(): Date { return new RealDate(this.getTime() + offsetAt(this.getTime())); }
    private edit(change: (wall: Date) => number): number { return this.setTime(instantOf(change(this.wall()), offsetAt)); }

    getFullYear() { return this.wall().getUTCFullYear(); }
    getMonth() { return this.wall().getUTCMonth(); }
    getDate() { return this.wall().getUTCDate(); }
    getDay() { return this.wall().getUTCDay(); }
    getHours() { return this.wall().getUTCHours(); }
    getMinutes() { return this.wall().getUTCMinutes(); }
    getSeconds() { return this.wall().getUTCSeconds(); }
    getTimezoneOffset() { return -offsetAt(this.getTime()) / 60_000; }

    toLocaleString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleString(l, { timeZone, ...o }); }
    toLocaleDateString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleDateString(l, { timeZone, ...o }); }
    toLocaleTimeString(l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) { return super.toLocaleTimeString(l, { timeZone, ...o }); }

    setFullYear(...a: [number, number?, number?]) { return this.edit((w) => w.setUTCFullYear(...(a as [number]))); }
    setMonth(...a: [number, number?]) { return this.edit((w) => w.setUTCMonth(...(a as [number]))); }
    setDate(day: number) { return this.edit((w) => w.setUTCDate(day)); }
    setHours(...a: [number, number?, number?, number?]) { return this.edit((w) => w.setUTCHours(...(a as [number]))); }
    setMinutes(...a: [number, number?, number?]) { return this.edit((w) => w.setUTCMinutes(...(a as [number]))); }
    setSeconds(...a: [number, number?]) { return this.edit((w) => w.setUTCSeconds(...(a as [number]))); }
    setMilliseconds(ms: number) { return this.edit((w) => w.setUTCMilliseconds(ms)); }
  }
  return ZonedDate as unknown as DateConstructor;
}

/**
 * Run `work` with `Date` reading local time in `timeZone` (UTC if unknown) and
 * the clock at `now`. Throws if `work` returns a promise: the rest of it would
 * run after the real `Date` is back.
 */
export function runInZone<T>(timeZone: string, now: Date, work: () => T): T {
  const outer = globalThis.Date;
  globalThis.Date = zonedDate(zoneOf(timeZone), now.getTime());
  try {
    const result = work();
    if (typeof (result as { then?: unknown } | null | undefined)?.then === "function") {
      throw new TypeError("runInZone only runs synchronous work");
    }
    return result;
  } finally {
    globalThis.Date = outer;
  }
}
