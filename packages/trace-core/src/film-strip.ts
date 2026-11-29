import { formatTimestamp } from "./time";
import type { Screenshot } from "./types";

/** A stretch of a trace, as trace timestamps in microseconds. */
export interface TimeWindow {
  start: number;
  end: number;
}

export interface FrameSelectionOptions {
  /**
   * Restrict frames to this window, plus one context frame on each side. Frame
   * times count from its start. Defaults to the first through the last
   * screenshot.
   */
  window?: TimeWindow;
  /**
   * Re-sample the strip onto a fixed timeline, one frame every `intervalMs`,
   * each showing the most recent screenshot at that moment. Disabled when
   * omitted or <= 0.
   */
  intervalMs?: number;
}

export interface FilmStripFrame extends Screenshot {
  index: number;
  /** Timeline position (µs) this frame stands for when interval sampling is on. */
  syntheticTimestamp?: number;
  /** Timestamp (µs) the frame is shown at: `syntheticTimestamp` if set, else `timestamp`. */
  displayTimestamp: number;
  /** Display time relative to the strip's origin, e.g. `"250ms"` or `"1.20s"`. */
  relativeTime: string;
  /** Milliseconds since the previous frame's display time (0 for the first frame). */
  delta: number;
}

type SampledScreenshot = Screenshot & { syntheticTimestamp?: number };

/** Time between the first and last screenshot, in ms. */
export function screenshotSpanMs(screenshots: readonly Screenshot[]): number {
  if (screenshots.length === 0) return 0;
  return (screenshots[screenshots.length - 1].timestamp - screenshots[0].timestamp) / 1000;
}

/**
 * Picks the frames of a film strip from timestamp-sorted screenshots,
 * applying the optional window and interval sampling.
 */
export function selectFilmStripFrames(
  screenshots: readonly Screenshot[],
  options: FrameSelectionOptions = {},
): FilmStripFrame[] {
  if (screenshots.length === 0) return [];

  const window = options.window ?? {
    start: screenshots[0].timestamp,
    end: screenshots[screenshots.length - 1].timestamp,
  };

  const intervalMs = options.intervalMs ?? 0;
  // One screenshot needs no sampling on its own, but in a window it must
  // still fill the window's steps, so it lines up with other strips.
  const sampling = intervalMs > 0 && (screenshots.length > 1 || options.window !== undefined);
  // Interval sampling runs to the first step at or after the end, so keep the
  // screenshots up to that step, not only up to the end.
  const steps = sampling ? samplingSteps(window, intervalMs) : 0;
  const inWindow = filterToWindow(
    screenshots,
    window.start,
    sampling ? window.start + steps * intervalMs * 1000 : window.end,
  );
  const sampled: SampledScreenshot[] = sampling
    ? sampleAtInterval(inWindow, intervalMs, window.start, steps)
    : inWindow;

  return sampled.map((shot, index) => {
    const displayTimestamp = shot.syntheticTimestamp ?? shot.timestamp;
    const previous = index > 0 ? sampled[index - 1] : null;
    const previousDisplay = previous
      ? (previous.syntheticTimestamp ?? previous.timestamp)
      : displayTimestamp;
    return {
      ...shot,
      index,
      displayTimestamp,
      relativeTime: formatTimestamp(displayTimestamp, window.start),
      delta: (displayTimestamp - previousDisplay) / 1000,
    };
  });
}

/**
 * Keeps screenshots inside [start, end] (µs), plus the last frame at or before
 * `start` and the first at or after `end`. Screenshots are discrete samples, so
 * these context frames show what was on screen at each boundary.
 */
function filterToWindow(shots: readonly Screenshot[], start: number, end: number): Screenshot[] {
  let startIndex = 0;
  for (let i = 0; i < shots.length; i++) {
    if (shots[i].timestamp <= start) startIndex = i;
    else break;
  }

  let endIndex = shots.length - 1;
  for (let i = 0; i < shots.length; i++) {
    if (shots[i].timestamp >= end) {
      endIndex = i;
      break;
    }
  }

  return shots.filter(
    (shot, index) =>
      (index === startIndex || shot.timestamp >= start) &&
      (index === endIndex || shot.timestamp <= end),
  );
}

/**
 * A strip samples at most this many frames. A window hours long at a short
 * interval would otherwise hang the page building millions of frames.
 */
export const MAX_SAMPLED_FRAMES = 5000;

/** Round intervals to raise a too-short one to, in ms. Past these, whole seconds. */
const FITTING_STEPS_MS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000];

/** How many frames interval sampling makes for a strip `durationMs` long, before the cap. */
export function sampledFrameCount(durationMs: number, intervalMs: number): number {
  return Math.ceil(Math.max(0, durationMs) / intervalMs - 1e-9) + 1;
}

/**
 * `requestedMs`, or the shortest round interval at which a strip `durationMs`
 * long fits in `MAX_SAMPLED_FRAMES` frames. Sampling caps a strip at that
 * many, and a capped strip stops before its end.
 */
export function intervalThatFits(durationMs: number, requestedMs: number): number {
  if (sampledFrameCount(durationMs, requestedMs) <= MAX_SAMPLED_FRAMES) return requestedMs;
  const needed = durationMs / (MAX_SAMPLED_FRAMES - 1);
  return (
    FITTING_STEPS_MS.find((step) => step >= needed && step > requestedMs) ??
    Math.ceil(needed / 1000) * 1000
  );
}

/**
 * The number of interval steps from the window's start to the first step at
 * or after its end, so the last frame shows the screen once the end has
 * passed. Capped so a strip has at most `MAX_SAMPLED_FRAMES` frames.
 */
function samplingSteps(window: TimeWindow, intervalMs: number): number {
  const durationMs = Math.max(0, (window.end - window.start) / 1000);
  // A small tolerance, so float error does not add a step past an exact end.
  const steps = Math.ceil(durationMs / intervalMs - 1e-9);
  return Math.min(steps, MAX_SAMPLED_FRAMES - 1);
}

/** Re-samples screenshots onto a fixed timeline: `steps + 1` frames, `intervalMs` apart. */
function sampleAtInterval(
  shots: Screenshot[],
  intervalMs: number,
  start: number,
  steps: number,
): SampledScreenshot[] {
  const sampled: SampledScreenshot[] = [];
  let shotIndex = 0;
  for (let step = 0; step <= steps; step++) {
    const syntheticTimestamp = start + step * intervalMs * 1000;
    while (shotIndex < shots.length - 1 && shots[shotIndex + 1].timestamp <= syntheticTimestamp) {
      shotIndex++;
    }
    sampled.push({ ...shots[shotIndex], syntheticTimestamp });
  }
  return sampled;
}
