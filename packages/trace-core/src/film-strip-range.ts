import type { TimeWindow } from "./film-strip";
import type { ParsedTrace } from "./types";

/** What a film strip starts at. Frame times count from it. */
export type StartAnchor =
  | { type: "first-screenshot" }
  | { type: "navigation-start" }
  | { type: "soft-navigation-start" }
  | { type: "first-input" }
  | { type: "mark"; name: string }
  /** A time after the first screenshot, in ms. */
  | { type: "time"; ms: number };

/** What a film strip ends at. */
export type EndAnchor =
  | { type: "last-screenshot" }
  /** A time after the start, in ms. */
  | { type: "time"; ms: number }
  | { type: "mark"; name: string }
  | { type: "fcp" }
  | { type: "lcp" }
  /** The last layout shift, or the last one that scores at least `minScore`. */
  | { type: "last-layout-shift"; minScore?: number };

export const FIRST_SCREENSHOT: StartAnchor = { type: "first-screenshot" };
export const LAST_SCREENSHOT: EndAnchor = { type: "last-screenshot" };

export interface FilmStripRangeOptions {
  /** Defaults to the first screenshot. */
  start?: StartAnchor;
  /** Defaults to the last screenshot. */
  end?: EndAnchor;
}

/** Where a film strip starts and ends in its trace. */
export interface FilmStripRange extends TimeWindow {
  /** Trace timestamp (µs) the strip starts at. Frame times count from here. */
  start: number;
  /** Trace timestamp (µs) the strip ends at. */
  end: number;
  /**
   * The anchors that could not be used: the trace does not have them, or the
   * end is not after the start. The strip starts at the first screenshot or
   * ends at the last one in their place.
   */
  unresolved: ("start" | "end")[];
}

/**
 * Resolves the start and end anchors to trace timestamps. Returns `null` for a
 * trace without screenshots.
 */
export function resolveFilmStripRange(
  trace: Pick<ParsedTrace, "screenshots" | "moments">,
  options: FilmStripRangeOptions = {},
): FilmStripRange | null {
  const { screenshots } = trace;
  if (screenshots.length === 0) return null;
  const first = screenshots[0].timestamp;
  const last = screenshots[screenshots.length - 1].timestamp;
  const unresolved: ("start" | "end")[] = [];

  let start = resolveStart(trace, options.start ?? FIRST_SCREENSHOT);
  if (start === null) {
    unresolved.push("start");
    start = first;
  }

  const endAnchor = options.end ?? LAST_SCREENSHOT;
  let end = resolveEnd(trace, endAnchor, start);
  // A trace with one screenshot starts and ends on it: a strip of no length,
  // but a real one. Any other end must come after the start.
  const emptyButReal = end === start && endAnchor.type === "last-screenshot";
  if (end === null || (end <= start && !emptyButReal)) {
    unresolved.push("end");
    end = Math.max(start, last);
  }

  return { start, end, unresolved };
}

/** The trace timestamp (µs) of a start anchor, or `null` when the trace does not have it. */
export function resolveStart(
  trace: Pick<ParsedTrace, "screenshots" | "moments">,
  anchor: StartAnchor,
): number | null {
  const { screenshots, moments } = trace;
  switch (anchor.type) {
    case "first-screenshot":
      return screenshots[0]?.timestamp ?? null;
    case "navigation-start":
      return moments.navigationStart;
    case "soft-navigation-start":
      return moments.softNavigationStarts[0] ?? null;
    case "first-input":
      return moments.firstInput;
    case "mark":
      return moments.marks.find((mark) => mark.name === anchor.name)?.timestamp ?? null;
    case "time":
      return screenshots.length > 0 ? screenshots[0].timestamp + anchor.ms * 1000 : null;
  }
}

/**
 * The trace timestamp (µs) of an end anchor for a strip that starts at
 * `start`, or `null` when the trace does not have it. A mark set more than
 * once ends the strip at its first time after the start.
 */
export function resolveEnd(
  trace: Pick<ParsedTrace, "screenshots" | "moments">,
  anchor: EndAnchor,
  start: number,
): number | null {
  const { screenshots, moments } = trace;
  switch (anchor.type) {
    case "last-screenshot":
      return screenshots[screenshots.length - 1]?.timestamp ?? null;
    case "time":
      return start + anchor.ms * 1000;
    case "mark":
      return (
        moments.marks.find((mark) => mark.name === anchor.name && mark.timestamp > start)
          ?.timestamp ?? null
      );
    case "fcp":
      return moments.firstContentfulPaint;
    case "lcp":
      return moments.lcpCandidates.at(-1) ?? null;
    case "last-layout-shift":
      return (
        moments.layoutShifts.filter((shift) => shift.score >= (anchor.minScore ?? 0)).at(-1)
          ?.timestamp ?? null
      );
  }
}

/** The start anchors a trace has, one per mark name. Times are left out. */
export function startAnchorsIn(trace: Pick<ParsedTrace, "moments">): StartAnchor[] {
  const { moments } = trace;
  const anchors: StartAnchor[] = [FIRST_SCREENSHOT];
  if (moments.navigationStart !== null) anchors.push({ type: "navigation-start" });
  if (moments.softNavigationStarts.length > 0) anchors.push({ type: "soft-navigation-start" });
  if (moments.firstInput !== null) anchors.push({ type: "first-input" });
  for (const name of markNames(trace)) anchors.push({ type: "mark", name });
  return anchors;
}

/** The end anchors a trace has, one per mark name. Times are left out. */
export function endAnchorsIn(trace: Pick<ParsedTrace, "moments">): EndAnchor[] {
  const { moments } = trace;
  const anchors: EndAnchor[] = [LAST_SCREENSHOT];
  for (const name of markNames(trace)) anchors.push({ type: "mark", name });
  if (moments.firstContentfulPaint !== null) anchors.push({ type: "fcp" });
  if (moments.lcpCandidates.length > 0) anchors.push({ type: "lcp" });
  if (moments.layoutShifts.length > 0) anchors.push({ type: "last-layout-shift" });
  return anchors;
}

/** The names of the trace's user timing marks, each once, in the order they were first set. */
export function markNames(trace: Pick<ParsedTrace, "moments">): string[] {
  return [...new Set(trace.moments.marks.map((mark) => mark.name))];
}

const START_KEYWORDS = [
  "first-screenshot",
  "navigation-start",
  "soft-navigation-start",
  "first-input",
] as const;
const END_KEYWORDS = ["last-screenshot", "fcp", "lcp", "last-layout-shift"] as const;

/**
 * Reads a start anchor written as text: `first-screenshot`,
 * `navigation-start`, `soft-navigation-start`, `first-input`, `mark:<name>`,
 * or `<n>ms` after the first screenshot. Throws on anything else.
 */
export function parseStartAnchor(text: string): StartAnchor {
  const value = text.trim();
  if ((START_KEYWORDS as readonly string[]).includes(value)) {
    return { type: value as (typeof START_KEYWORDS)[number] };
  }
  const shared = parseShared(value);
  if (shared) return shared;
  throw new Error(
    `Unknown start "${text}". Use ${START_KEYWORDS.join(", ")}, mark:<name> or a time such as 500ms.`,
  );
}

/**
 * Reads an end anchor written as text: `last-screenshot`, `fcp`, `lcp`,
 * `last-layout-shift`, `last-layout-shift:<min score>`, `mark:<name>`, or
 * `<n>ms` after the start. Throws on
 * anything else.
 */
export function parseEndAnchor(text: string): EndAnchor {
  const value = text.trim();
  if ((END_KEYWORDS as readonly string[]).includes(value)) {
    return { type: value as (typeof END_KEYWORDS)[number] };
  }
  if (value.startsWith("last-layout-shift:")) {
    return {
      type: "last-layout-shift",
      minScore: parseScore(value.slice("last-layout-shift:".length)),
    };
  }
  const shared = parseShared(value);
  if (shared) return shared;
  throw new Error(
    `Unknown end "${text}". Use ${END_KEYWORDS.join(", ")}, last-layout-shift:<min score>, mark:<name> or a time such as 3000ms.`,
  );
}

/** Reads a layout shift score such as `0.05`. */
export function parseScore(text: string): number {
  const score = Number(text);
  if (text.trim() === "" || !Number.isFinite(score) || score < 0) {
    throw new Error(
      `A layout shift score must be a number of 0 or more, such as 0.05. Got "${text}".`,
    );
  }
  return score;
}

function parseShared(
  value: string,
): { type: "mark"; name: string } | { type: "time"; ms: number } | null {
  if (value.startsWith("mark:")) {
    const name = value.slice("mark:".length);
    if (name === "") throw new Error("mark: needs the name of a mark, such as mark:hero-visible.");
    return { type: "mark", name };
  }
  const time = /^(\d+(?:\.\d+)?)\s*ms$/.exec(value);
  if (!time) return null;
  const ms = Number(time[1]);
  if (!Number.isFinite(ms)) throw new Error(`The time "${value}" is too large.`);
  return { type: "time", ms };
}

/** Writes an anchor as the text `parseStartAnchor` and `parseEndAnchor` read. */
export function formatAnchor(anchor: StartAnchor | EndAnchor): string {
  switch (anchor.type) {
    case "mark":
      return `mark:${anchor.name}`;
    case "time":
      return `${anchor.ms}ms`;
    case "last-layout-shift":
      return anchor.minScore ? `last-layout-shift:${anchor.minScore}` : anchor.type;
    default:
      return anchor.type;
  }
}

/** Describes an anchor for people, for example "navigation start" or "mark “hero”". */
export function describeAnchor(anchor: StartAnchor | EndAnchor): string {
  switch (anchor.type) {
    case "first-screenshot":
      return "first screenshot";
    case "last-screenshot":
      return "last screenshot";
    case "navigation-start":
      return "navigation start";
    case "soft-navigation-start":
      return "soft navigation start";
    case "first-input":
      return "first click or tap";
    case "mark":
      return `mark “${anchor.name}”`;
    case "fcp":
      return "first contentful paint";
    case "lcp":
      return "last LCP candidate";
    case "last-layout-shift":
      return anchor.minScore
        ? `last layout shift of ${anchor.minScore} or more`
        : "last layout shift";
    case "time":
      return `${anchor.ms} ms`;
  }
}
