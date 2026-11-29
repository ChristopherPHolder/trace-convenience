import { MAX_SAMPLED_FRAMES, selectFilmStripFrames, type FilmStripFrame } from "./film-strip";
import {
  describeAnchor,
  FIRST_SCREENSHOT,
  LAST_SCREENSHOT,
  resolveFilmStripRange,
  type EndAnchor,
  type FilmStripRange,
  type StartAnchor,
} from "./film-strip-range";
import { layoutFilmStripMarkers, type FilmStripMarker, type MarkerDefinition } from "./markers";
import { formatTimestamp } from "./time";
import type { ParsedTrace } from "./types";

/** One trace to compare, with its heading. */
export interface ComparisonTrace {
  label: string;
  trace: Pick<ParsedTrace, "screenshots" | "moments">;
}

export interface ComparisonOptions {
  /** Time between columns, in ms. Every row is sampled on this clock. */
  intervalMs: number;
  /** What every row starts at. Defaults to its first screenshot. */
  start?: StartAnchor;
  /** What every row ends at. Defaults to its last screenshot. */
  end?: EndAnchor;
  /** Markers to place on every row. */
  markers?: readonly MarkerDefinition[];
}

/** How a row's time compares with the other rows'. */
export type ComparisonVerdict = "good" | "bad" | "neutral";

export interface ComparisonRow {
  label: string;
  /** Where the row starts and ends in its trace. `null` without screenshots. */
  range: FilmStripRange | null;
  /** One frame per column, from the row's start to the first column at or after its end. */
  frames: FilmStripFrame[];
  markers: FilmStripMarker[];
  /** Milliseconds from the row's start to its end. */
  durationMs: number;
  /** The row's end on the shared axis, as a fractional column. */
  endColumn: number;
  /** A short name for the end, such as `content stable` or `LCP`. */
  endLabel: string;
  /**
   * The end label with the time, such as `content stable 1.70s`. When the
   * trace lacks the start or end, it says so, as in
   * `last frame 1.20s · no mark “done”`, so an export never passes a fallback
   * off as the measurement.
   */
  value: string;
  /**
   * The fastest rows are good, the slowest bad, the rest and ties neutral. A
   * row that fell back to its screenshots is neutral and left out of the
   * comparison, because it measures something else.
   */
  verdict: ComparisonVerdict;
}

export interface AxisTick {
  column: number;
  /** Set on the ticks that get a label, such as `500ms`. */
  label?: string;
}

/** Rows of frames on one clock: column `k` is `k × intervalMs` after each row's start. */
export interface ComparisonLayout {
  rows: ComparisonRow[];
  /** The longest row's frame count. */
  columns: number;
  /**
   * Time between columns, in ms. It is the requested interval unless the
   * longest row would need more than `MAX_SAMPLED_FRAMES` columns at it; then
   * it is the shortest round interval at which every row fits.
   */
  intervalMs: number;
  /** The interval that was asked for. */
  requestedIntervalMs: number;
  /** One tick per column; some are labelled. */
  ticks: AxisTick[];
}

/** At most this many labels on the axis. */
const MAX_AXIS_LABELS = 10;

/** Steps between axis labels that read well, in ms. Whole seconds are always fine. */
const NICE_STEPS_MS = [10, 20, 25, 50, 100, 200, 250, 500];

/**
 * Lays out traces as rows on one clock. Each row starts at its own start
 * event and ends at its own end, so a row that finishes sooner is shorter.
 */
export function layoutComparison(
  traces: readonly ComparisonTrace[],
  options: ComparisonOptions,
): ComparisonLayout {
  if (!(options.intervalMs > 0)) throw new Error("A comparison needs an interval above 0 ms.");
  const ranges = traces.map(({ trace }) =>
    resolveFilmStripRange(trace, { start: options.start, end: options.end }),
  );
  const longestMs = Math.max(
    0,
    ...ranges.map((range) => (range ? (range.end - range.start) / 1000 : 0)),
  );
  const intervalMs = fittingInterval(options.intervalMs, longestMs);

  const rows = traces.map(({ label, trace }, index): Omit<ComparisonRow, "verdict"> => {
    const range = ranges[index];
    const endMissing = range?.unresolved.includes("end") ?? false;
    const endLabel = shortEndLabel(endMissing ? LAST_SCREENSHOT : options.end);
    if (!range) {
      return {
        label,
        range,
        frames: [],
        markers: [],
        durationMs: 0,
        endColumn: 0,
        endLabel,
        value: "no screenshots",
      };
    }
    const frames = selectFilmStripFrames(trace.screenshots, { window: range, intervalMs });
    const durationMs = (range.end - range.start) / 1000;
    const missing = [
      range.unresolved.includes("start")
        ? `no ${describeAnchor(options.start ?? FIRST_SCREENSHOT)}`
        : null,
      endMissing ? `no ${describeAnchor(options.end ?? LAST_SCREENSHOT)}` : null,
    ].filter((note) => note !== null);
    return {
      label,
      range,
      frames,
      markers: layoutFilmStripMarkers(trace, options.markers ?? [], frames, range),
      durationMs,
      endColumn: durationMs / intervalMs,
      endLabel,
      value: [`${endLabel} ${formatTimestamp(range.end, range.start)}`, ...missing].join(" · "),
    };
  });

  const comparable = (row: Omit<ComparisonRow, "verdict">) =>
    row.range !== null && row.range.unresolved.length === 0;
  const timed = rows.filter(comparable).map((row) => row.durationMs);
  const fastest = Math.min(...timed);
  const slowest = Math.max(...timed);
  const verdictOf = (row: Omit<ComparisonRow, "verdict">): ComparisonVerdict => {
    if (!comparable(row) || timed.length < 2 || fastest === slowest) return "neutral";
    if (row.durationMs === fastest) return "good";
    return row.durationMs === slowest ? "bad" : "neutral";
  };

  const columns = Math.max(0, ...rows.map((row) => row.frames.length));
  return {
    rows: rows.map((row) => ({ ...row, verdict: verdictOf(row) })),
    columns,
    intervalMs,
    requestedIntervalMs: options.intervalMs,
    ticks: axisTicks(columns, intervalMs),
  };
}

/** Round intervals to raise a too-short one to, in ms. Past these, whole seconds. */
const FITTING_STEPS_MS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000];

/**
 * The requested interval, or the shortest round one at which a row of
 * `longestMs` fits in `MAX_SAMPLED_FRAMES` columns. Sampling caps a strip at
 * that many frames, and a capped row would stop before its end.
 */
function fittingInterval(requestedMs: number, longestMs: number): number {
  const needed = longestMs / (MAX_SAMPLED_FRAMES - 1);
  if (requestedMs >= needed) return requestedMs;
  return (
    FITTING_STEPS_MS.find((step) => step >= needed && step > requestedMs) ??
    Math.ceil(needed / 1000) * 1000
  );
}

function axisTicks(columns: number, intervalMs: number): AxisTick[] {
  const every = labelEvery(columns, intervalMs);
  return Array.from({ length: columns }, (_, column) =>
    column % every === 0
      ? { column, label: formatTimestamp(column * intervalMs * 1000) }
      : { column },
  );
}

/** How many columns apart the axis labels are. */
function labelEvery(columns: number, intervalMs: number): number {
  const fits = (every: number) => Math.floor((columns - 1) / every) + 1 <= MAX_AXIS_LABELS;
  const nice = (ms: number) => NICE_STEPS_MS.includes(ms) || ms % 1000 === 0;
  for (let every = 1; every < columns; every++) {
    if (fits(every) && nice(every * intervalMs)) return every;
  }
  for (let every = 1; every < columns; every++) {
    if (fits(every)) return every;
  }
  return Math.max(1, columns);
}

/** A short name for what a row ends at, for its heading. */
export function shortEndLabel(end: EndAnchor | undefined): string {
  switch (end?.type) {
    case undefined:
    case "last-screenshot":
      return "last frame";
    case "mark":
      return end.name.replace(/[-_]+/g, " ");
    case "fcp":
      return "FCP";
    case "lcp":
      return "LCP";
    case "last-layout-shift":
      return "last shift";
    case "time":
      return "end";
  }
}
