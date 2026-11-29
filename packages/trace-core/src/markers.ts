import type { FilmStripFrame, TimeWindow } from "./film-strip";
import { parseScore, type EndAnchor } from "./film-strip-range";
import { formatTimestamp } from "./time";
import type { ParsedTrace } from "./types";

/** Where a marker's times come from. */
export type MarkerSource =
  /** Every time the page set this user timing mark. */
  | { type: "mark"; name: string }
  | { type: "fcp" }
  /** The last LCP candidate. */
  | { type: "lcp" }
  /** Every layout shift that scores at least `minScore`. */
  | { type: "layout-shifts"; minScore: number }
  /** A time after the start of the strip, in ms. */
  | { type: "time"; ms: number };

/** A marker to draw on a film strip. */
export interface MarkerDefinition {
  source: MarkerSource;
  /** Replaces the default label, such as `LCP` or the mark's name. */
  label?: string;
}

/** A marker placed on a strip's time axis. */
export interface FilmStripMarker {
  /** Index of the definition it came from. */
  definition: number;
  label: string;
  /** Trace timestamp in microseconds. */
  timestamp: number;
  /** Milliseconds from the start of the strip. */
  offsetMs: number;
  /** `offsetMs` formatted like a frame time, e.g. `"968ms"` or `"1.26s"`. */
  time: string;
  /**
   * Where the marker sits, as a fractional frame index: 2 is on the third
   * frame, 2.5 halfway to the fourth. Renderers draw it at that point between
   * the frames' centres.
   */
  position: number;
  /** The label's row, 0 first, so that labels of nearby markers do not overlap. */
  lane: number;
}

/** Markers closer than this, in frames, put their labels on different rows. */
const LANE_GAP_FRAMES = 1;

/**
 * Places the markers on a strip: resolves each definition to its times in the
 * trace and puts them between the frames they fall between. Markers outside
 * the frames' span are left out.
 */
export function layoutFilmStripMarkers(
  trace: Pick<ParsedTrace, "moments">,
  definitions: readonly MarkerDefinition[],
  frames: readonly Pick<FilmStripFrame, "displayTimestamp">[],
  range: Pick<TimeWindow, "start">,
): FilmStripMarker[] {
  if (frames.length === 0) return [];

  const markers = definitions.flatMap((definition, index) =>
    markerTimes(trace, definition.source, range.start).map(({ timestamp, label }) => ({
      definition: index,
      label: definition.label?.trim() || label,
      timestamp,
    })),
  );

  const placed = markers
    .map((marker) => ({ ...marker, position: positionOf(marker.timestamp, frames) }))
    .filter((marker): marker is typeof marker & { position: number } => marker.position !== null)
    .sort((a, b) => a.position - b.position);

  const laneEnds: number[] = [];
  return placed.map((marker) => {
    let lane = laneEnds.findIndex((end) => marker.position - end >= LANE_GAP_FRAMES);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = marker.position;
    const offsetMs = (marker.timestamp - range.start) / 1000;
    return {
      ...marker,
      offsetMs,
      time: formatTimestamp(marker.timestamp, range.start),
      lane,
    };
  });
}

/** The times and default labels of one marker source. */
function markerTimes(
  trace: Pick<ParsedTrace, "moments">,
  source: MarkerSource,
  start: number,
): { timestamp: number; label: string }[] {
  const { moments } = trace;
  switch (source.type) {
    case "mark":
      return moments.marks
        .filter((mark) => mark.name === source.name)
        .map((mark) => ({ timestamp: mark.timestamp, label: mark.name }));
    case "fcp":
      return moments.firstContentfulPaint === null
        ? []
        : [{ timestamp: moments.firstContentfulPaint, label: "FCP" }];
    case "lcp": {
      const lcp = moments.lcpCandidates.at(-1);
      return lcp === undefined ? [] : [{ timestamp: lcp, label: "LCP" }];
    }
    case "layout-shifts":
      return moments.layoutShifts
        .filter((shift) => shift.score >= source.minScore)
        .map((shift) => ({
          timestamp: shift.timestamp,
          label: `Shift ${roundScore(shift.score)}`,
        }));
    case "time":
      return [{ timestamp: start + source.ms * 1000, label: "Marker" }];
  }
}

/** A fractional frame index for `timestamp`, or `null` outside the frames. */
function positionOf(
  timestamp: number,
  frames: readonly Pick<FilmStripFrame, "displayTimestamp">[],
): number | null {
  const first = frames[0].displayTimestamp;
  const last = frames[frames.length - 1].displayTimestamp;
  if (timestamp < first || timestamp > last) return null;

  for (let i = 0; i < frames.length - 1; i++) {
    const from = frames[i].displayTimestamp;
    const to = frames[i + 1].displayTimestamp;
    if (timestamp >= from && timestamp < to) return i + (timestamp - from) / (to - from);
  }
  return frames.length - 1;
}

function roundScore(score: number): string {
  return score >= 0.01 ? score.toFixed(2) : score.toFixed(3);
}

/** The marker sources a trace has, one per mark name. Times are left out. */
export function markerSourcesIn(trace: Pick<ParsedTrace, "moments">): MarkerSource[] {
  const { moments } = trace;
  const sources: MarkerSource[] = [];
  for (const name of new Set(moments.marks.map((mark) => mark.name))) {
    sources.push({ type: "mark", name });
  }
  if (moments.firstContentfulPaint !== null) sources.push({ type: "fcp" });
  if (moments.lcpCandidates.length > 0) sources.push({ type: "lcp" });
  if (moments.layoutShifts.length > 0) sources.push({ type: "layout-shifts", minScore: 0 });
  return sources;
}

/**
 * The end anchor that ends a strip on a marker. For layout shifts, that is
 * the last shift above the threshold.
 */
export function markerEndAnchor(source: MarkerSource): EndAnchor {
  switch (source.type) {
    case "layout-shifts":
      return { type: "last-layout-shift", minScore: source.minScore || undefined };
    default:
      return source;
  }
}

/**
 * Reads a marker written as text: `fcp`, `lcp`, `mark:<name>`,
 * `layout-shifts`, `layout-shifts:<min score>` or `<n>ms` after the start,
 * optionally followed by `=<label>`. Throws on anything else.
 */
export function parseMarker(text: string): MarkerDefinition {
  const separator = labelSeparator(text);
  const sourceText = (separator === -1 ? text : text.slice(0, separator)).trim();
  const label = separator === -1 ? undefined : text.slice(separator + 1).trim() || undefined;

  let source: MarkerSource;
  if (sourceText === "fcp" || sourceText === "lcp") {
    source = { type: sourceText };
  } else if (sourceText === "layout-shifts") {
    source = { type: "layout-shifts", minScore: 0 };
  } else if (sourceText.startsWith("layout-shifts:")) {
    source = {
      type: "layout-shifts",
      minScore: parseScore(sourceText.slice("layout-shifts:".length)),
    };
  } else if (sourceText.startsWith("mark:") && sourceText.length > "mark:".length) {
    source = { type: "mark", name: unescapeName(sourceText.slice("mark:".length)) };
  } else {
    const time = /^(\d+(?:\.\d+)?)\s*ms$/.exec(sourceText);
    if (!time) {
      throw new Error(
        `Unknown marker "${text}". Use fcp, lcp, mark:<name>, layout-shifts[:<min score>] or a time such as 1200ms, optionally followed by =<label>.`,
      );
    }
    const ms = Number(time[1]);
    if (!Number.isFinite(ms)) throw new Error(`The time "${sourceText}" is too large.`);
    source = { type: "time", ms };
  }
  return label === undefined ? { source } : { source, label };
}

/** Writes a marker as the text `parseMarker` reads. */
export function formatMarker(definition: MarkerDefinition): string {
  const { source } = definition;
  let text: string;
  switch (source.type) {
    case "mark":
      text = `mark:${escapeName(source.name)}`;
      break;
    case "layout-shifts":
      text = source.minScore ? `layout-shifts:${source.minScore}` : "layout-shifts";
      break;
    case "time":
      text = `${source.ms}ms`;
      break;
    default:
      text = source.type;
  }
  return definition.label ? `${text}=${definition.label}` : text;
}

/**
 * In the text form, `=` starts the label, so a mark name writes `=` as `\=`
 * and `\` as `\\`. The label is everything after the first unescaped `=`.
 */
function escapeName(name: string): string {
  return name.replace(/[\\=]/g, (char) => `\\${char}`);
}

function unescapeName(name: string): string {
  return name.replace(/\\([\\=])/g, "$1");
}

/** The index of the first `=` not escaped with `\`, or -1. */
function labelSeparator(text: string): number {
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "=") return i;
  }
  return -1;
}

/**
 * Gives each label a row so that none overlaps the one before it in its row.
 * `items` are in any order; each has the x its label starts at and its width,
 * in the renderer's units. Returns the row of each item, 0 first.
 */
export function stackLabels(items: readonly { x: number; width: number }[], gap = 4): number[] {
  const order = items.map((_, index) => index).sort((a, b) => items[a].x - items[b].x);
  const rowEnds: number[] = [];
  const rows: number[] = Array.from({ length: items.length }, () => 0);
  for (const index of order) {
    const { x, width } = items[index];
    let row = rowEnds.findIndex((end) => x >= end + gap);
    if (row === -1) row = rowEnds.length;
    rowEnds[row] = x + width;
    rows[index] = row;
  }
  return rows;
}

/**
 * A safe guess at how wide a label is in a sans-serif font, so a layout can
 * size its rows before it has a canvas to measure on.
 */
export function estimateLabelWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.62 + fontSize;
}

/** Describes a marker source for people, for example "LCP" or "layout shifts of 0.05 or more". */
export function describeMarkerSource(source: MarkerSource): string {
  switch (source.type) {
    case "mark":
      return `mark “${source.name}”`;
    case "fcp":
      return "FCP";
    case "lcp":
      return "LCP";
    case "layout-shifts":
      return source.minScore ? `layout shifts of ${source.minScore} or more` : "every layout shift";
    case "time":
      return `${source.ms} ms after the start`;
  }
}
