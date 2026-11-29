import { writeFile } from "node:fs/promises";
import {
  describeAnchor,
  endAnchorsIn,
  formatAnchor,
  intervalThatFits,
  layoutComparison,
  MAX_SAMPLED_FRAMES,
  layoutFilmStripMarkers,
  measureComparison,
  measureComparisonFrame,
  measureFilmStrip,
  measureFilmStripFrame,
  paintComparison,
  paintComparisonFrame,
  paintFilmStrip,
  paintFilmStripFrame,
  parseTrace,
  resolveFilmStripRange,
  sampledFrameCount,
  selectFilmStripFrames,
  startAnchorsIn,
  type ComparisonLayout,
  type EndAnchor,
  type FilmStripFrame,
  type FilmStripMarker,
  type FilmStripRange,
  type ParsedTrace,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import type { CompareCommand, FilmStripCommand, ImageFormat } from "./args";
import { CliError } from "./errors";
import { readTrace } from "./read-trace";
import { decodeFrames, renderGif, renderPng, type Image } from "./render";

/** The film strip's GIF shows each frame this long, as the web app's does. */
const FILM_STRIP_GIF_DELAY_MS = 500;
/** The comparison GIF holds its last frame this long, so the result can be read. */
const COMPARISON_GIF_HOLD_MS = 2000;

/** The image a command wrote. */
export interface WrittenImage {
  file: string;
  format: ImageFormat;
  width: number;
  height: number;
}

/** When something happened, in ms. */
interface EventTimes {
  navigationStart: number | null;
  softNavigationStarts: number[];
  firstInput: number | null;
  firstContentfulPaint: number | null;
  lcp: number | null;
  layoutShifts: { timeMs: number; score: number }[];
  marks: { name: string; timeMs: number }[];
}

/** What `--json` prints for one trace. Event times are in ms from the trace's first screenshot. */
export interface StripReport {
  file: string;
  screenshots: number;
  start: { anchor: string; timeMs: number };
  end: { anchor: string; timeMs: number };
  /** From the start to the end, in ms. */
  durationMs: number;
  /** When each frame is shown, in ms from the start. */
  frames: { timeMs: number; screenshotMs: number }[];
  /** Where each marker falls, in ms from the start. */
  markers: { label: string; timeMs: number }[];
  /** The events found in the trace, in ms from the first screenshot. */
  events: EventTimes;
}

export interface FilmStripReport extends StripReport {
  intervalMs: number;
  image?: WrittenImage;
}

export interface CompareReport {
  /** Time between columns. Raised from `requestedIntervalMs` when the longest row would not fit. */
  intervalMs: number;
  requestedIntervalMs: number;
  columns: number;
  rows: (StripReport & { label: string; value: string; verdict: string })[];
  image?: WrittenImage;
}

export async function runFilmStrip(command: FilmStripCommand): Promise<FilmStripReport> {
  const trace = await loadTrace(command.trace);
  const range = resolveOrFail(command.trace, trace, command.start, command.end);
  failIfCapped(command.intervalMs, (range.end - range.start) / 1000);
  const frames = selectFilmStripFrames(trace.screenshots, {
    window: range,
    intervalMs: command.intervalMs,
  });
  const markers = layoutFilmStripMarkers(trace, command.markers, frames, range);

  const report: FilmStripReport = {
    ...stripReport(command.trace, trace, command, range, frames, markers),
    intervalMs: command.intervalMs,
  };
  if (!command.out) return report;

  const images = await decodeFrames(frames);
  const options = {
    frameHeight: command.frameHeight,
    showTimestamps: command.showTimestamps,
    markers,
    theme: command.theme,
  };
  if (command.format === "png") {
    const size = measureFilmStrip(images, options);
    await write(
      command.out,
      await renderPng(size, (ctx) => paintFilmStrip<Image>(ctx, frames, images, options)),
    );
    return { ...report, image: { file: command.out, format: "png", ...size } };
  }
  const size = measureFilmStripFrame(images, options);
  const gif = renderGif(
    size,
    frames.length,
    (ctx, index) => paintFilmStripFrame<Image>(ctx, frames, images, index, options),
    () => FILM_STRIP_GIF_DELAY_MS,
  );
  await write(command.out, gif);
  return { ...report, image: { file: command.out, format: "gif", ...size } };
}

export async function runCompare(command: CompareCommand): Promise<CompareReport> {
  const traces = await Promise.all(command.traces.map(loadTrace));
  traces.forEach((trace, index) =>
    resolveOrFail(command.traces[index], trace, command.start, command.end),
  );

  const layout = layoutComparison(
    traces.map((trace, index) => ({ label: command.labels[index], trace })),
    {
      intervalMs: command.intervalMs,
      start: command.start,
      end: command.end,
      markers: command.markers,
    },
  );
  const report: CompareReport = {
    intervalMs: layout.intervalMs,
    requestedIntervalMs: layout.requestedIntervalMs,
    columns: layout.columns,
    rows: layout.rows.map((row, index) => ({
      label: row.label,
      value: row.value,
      verdict: row.verdict,
      ...stripReport(
        command.traces[index],
        traces[index],
        command,
        row.range!,
        row.frames,
        row.markers,
      ),
    })),
  };
  if (!command.out) return report;

  const images = await Promise.all(layout.rows.map((row) => decodeFrames(row.frames)));
  const options = { title: command.title, theme: command.theme, frameHeight: command.frameHeight };
  if (command.format === "png") {
    const size = painting(() => measureComparison(layout, images, options));
    await write(
      command.out,
      await renderPng(size, (ctx) => paintComparison<Image>(ctx, layout, images, options)),
    );
    return { ...report, image: { file: command.out, format: "png", ...size } };
  }
  const size = measureComparisonFrame(layout, images, options);
  const gif = renderGif(
    size,
    layout.columns,
    (ctx, column) => paintComparisonFrame<Image>(ctx, layout, images, column, options),
    (column) => comparisonDelay(layout, column),
  );
  await write(command.out, gif);
  return { ...report, image: { file: command.out, format: "gif", ...size } };
}

async function loadTrace(file: string): Promise<ParsedTrace> {
  let trace: ParsedTrace;
  try {
    trace = parseTrace(await readTrace(file));
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(`${file} is not a Chrome trace: ${(error as Error).message}.`);
  }
  if (trace.screenshots.length === 0) {
    throw new CliError(
      `${file} has no screenshots. Record it with Screenshots on in the Performance panel.`,
    );
  }
  return trace;
}

/**
 * Fails when sampling would cap the strip before its end, suggesting an
 * interval that reaches it. A comparison raises its interval itself.
 */
function failIfCapped(intervalMs: number, durationMs: number): void {
  if (intervalMs <= 0) return;
  const frames = sampledFrameCount(durationMs, intervalMs);
  if (frames <= MAX_SAMPLED_FRAMES) return;
  throw new CliError(
    `The strip needs ${frames} frames at ${intervalMs} ms; it can have at most ${MAX_SAMPLED_FRAMES}. Use --interval ${intervalThatFits(durationMs, intervalMs)} or more.`,
  );
}

/** Resolves the range, and fails, listing what the trace has, when an anchor is missing. */
function resolveOrFail(
  file: string,
  trace: ParsedTrace,
  start: StartAnchor,
  end: EndAnchor,
): FilmStripRange {
  const range = resolveFilmStripRange(trace, { start, end })!;
  if (range.unresolved.includes("start")) {
    throw new CliError(
      `${file} has no ${describeAnchor(start)}. It can start at ${startAnchorsIn(trace).map(formatAnchor).join(", ")}, or a time such as 500ms.`,
    );
  }
  if (range.unresolved.includes("end")) {
    throw new CliError(
      `${file} has no ${describeAnchor(end)} after the start. It can end at ${endAnchorsIn(trace).map(formatAnchor).join(", ")}, or a time such as 3000ms.`,
    );
  }
  return range;
}

function stripReport(
  file: string,
  trace: ParsedTrace,
  command: { start: StartAnchor; end: EndAnchor },
  range: FilmStripRange,
  frames: readonly FilmStripFrame[],
  markers: readonly FilmStripMarker[],
): StripReport {
  const first = trace.screenshots[0].timestamp;
  const fromFirst = (timestamp: number) => (timestamp - first) / 1000;
  const fromStart = (timestamp: number) => (timestamp - range.start) / 1000;
  const { moments } = trace;
  return {
    file,
    screenshots: trace.screenshots.length,
    start: { anchor: formatAnchor(command.start), timeMs: fromFirst(range.start) },
    end: { anchor: formatAnchor(command.end), timeMs: fromFirst(range.end) },
    durationMs: fromStart(range.end),
    frames: frames.map((frame) => ({
      timeMs: fromStart(frame.displayTimestamp),
      screenshotMs: fromFirst(frame.timestamp),
    })),
    markers: markers.map((marker) => ({ label: marker.label, timeMs: marker.offsetMs })),
    events: {
      navigationStart: nullable(moments.navigationStart, fromFirst),
      softNavigationStarts: moments.softNavigationStarts.map(fromFirst),
      firstInput: nullable(moments.firstInput, fromFirst),
      firstContentfulPaint: nullable(moments.firstContentfulPaint, fromFirst),
      lcp: nullable(moments.lcpCandidates.at(-1) ?? null, fromFirst),
      layoutShifts: moments.layoutShifts.map((shift) => ({
        timeMs: fromFirst(shift.timestamp),
        score: shift.score,
      })),
      marks: moments.marks.map((mark) => ({ name: mark.name, timeMs: fromFirst(mark.timestamp) })),
    },
  };
}

function nullable(value: number | null, map: (value: number) => number): number | null {
  return value === null ? null : map(value);
}

/** The comparison GIF plays in real time, one column per interval, and holds the end. */
function comparisonDelay(layout: ComparisonLayout, column: number): number {
  return column === layout.columns - 1 ? COMPARISON_GIF_HOLD_MS : Math.max(20, layout.intervalMs);
}

/** Reports a painter's refusal, such as a comparison too long for one image, as a message. */
function painting<T>(paint: () => T): T {
  try {
    return paint();
  } catch (error) {
    throw new CliError(error instanceof Error ? error.message : String(error));
  }
}

async function write(file: string, bytes: Uint8Array): Promise<void> {
  try {
    await writeFile(file, bytes);
  } catch (error) {
    throw new CliError(`Cannot write ${file}: ${(error as Error).message}`);
  }
}
