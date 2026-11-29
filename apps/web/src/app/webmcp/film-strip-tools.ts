import { inject, type WebMcpToolDescriptor, type WebMcpToolExecute } from "@angular/core";
import {
  describeAnchor,
  formatAnchor,
  formatMarker,
  parseEndAnchor,
  parseMarker,
  parseStartAnchor,
  resolveFilmStripRange,
  type EndAnchor,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import { FilmStripExportService } from "../services/film-strip-export.service";
import { FilmStripSettingsService } from "../services/film-strip-settings.service";
import { FilmStripService } from "../services/film-strip.service";
import { TraceService } from "../services/trace.service";

/** Interval sampling accepts the same range as the slider in the settings dialog. */
const MIN_INTERVAL_MS = 10;
const MAX_INTERVAL_MS = 2000;

/** A long strip sampled at a short interval has thousands of frames. */
const MAX_REPORTED_FRAME_TIMES = 200;

const NO_TRACE_MESSAGE =
  "No trace is loaded. Ask the user to drop a Chrome DevTools performance trace (.json) on the page.";

/** A failure the agent can act on, such as a bad argument or a missing trace. */
class ToolError extends Error {}

/** What a tool returns in place of its result when the call could not be carried out. */
export interface ToolFailure {
  error: string;
}

/**
 * Returns a `ToolError` as `{ error }`. Chrome replaces an error thrown by a
 * tool with a generic failure, so a thrown message never reaches the agent.
 */
function reportingErrors(execute: WebMcpToolExecute): WebMcpToolExecute {
  return (input, client) => {
    try {
      const result = execute(input, client);
      return result instanceof Promise ? result.catch(toFailure) : result;
    } catch (error) {
      return toFailure(error);
    }
  };
}

function toFailure(error: unknown): ToolFailure {
  if (error instanceof ToolError) return { error: error.message };
  throw error;
}

/** What the tools report about the film strip. */
export interface FilmStripState {
  /** `null` until the user loads a trace. */
  trace: { fileName: string; screenshotCount: number; durationMs: number } | null;
  settings: {
    /** 0 when the strip shows every screenshot. */
    intervalMs: number;
    /** What the strip starts at, for example `navigation-start` or `mark:tap`. */
    start: string;
    /** What the strip ends at, for example `lcp` or `1500ms`. */
    end: string;
    showTimestamps: boolean;
    /** The markers, for example `lcp` or `mark:done=Content stable`. */
    markers: string[];
    showMarkers: boolean;
  };
  /**
   * Where the strip starts and ends, in ms from the first screenshot, and which
   * of `start` and `end` the trace lacks. `null` without screenshots.
   */
  range: { startMs: number; endMs: number; unresolved: ("start" | "end")[] } | null;
  /** The values `start`, `end` and `markers` can take for this trace, besides a time such as `500ms`. */
  options: { start: string[]; end: string[]; markers: string[] };
  /** Where each marker falls, in ms from the start of the strip. Markers outside the frames are left out. */
  markers: { label: string; timeMs: number }[];
  frames: {
    count: number;
    /** When each frame is shown, in ms from the start of the strip. Capped at the first 200 frames. */
    timesMs: number[];
    timesTruncated: boolean;
  };
}

/** Reads the state inside an injection context. */
function readState(): FilmStripState {
  const file = inject(TraceService).currentFile();
  const settings = inject(FilmStripSettingsService);
  const filmStrip = inject(FilmStripService);

  const screenshots = filmStrip.screenshots();
  const frames = filmStrip.frames();
  const range = filmStrip.range();
  const firstScreenshot = screenshots[0]?.timestamp ?? 0;
  const origin = range?.start ?? firstScreenshot;

  return {
    trace: file && {
      fileName: file.name,
      screenshotCount: screenshots.length,
      durationMs: Math.round(filmStrip.totalDurationMs()),
    },
    settings: {
      intervalMs: settings.useIntervalFiltering() ? settings.minIntervalMs() : 0,
      start: formatAnchor(settings.start()),
      end: formatAnchor(settings.end()),
      showTimestamps: settings.exportShowTimestamps(),
      markers: settings.markers().map(formatMarker),
      showMarkers: settings.showMarkers(),
    },
    range: range && {
      startMs: Math.round((range.start - firstScreenshot) / 1000),
      endMs: Math.round((range.end - firstScreenshot) / 1000),
      unresolved: range.unresolved,
    },
    options: {
      start: filmStrip.startAnchors().map(formatAnchor),
      end: filmStrip.endAnchors().map(formatAnchor),
      markers: filmStrip.markerSources().map((source) => formatMarker({ source })),
    },
    markers: filmStrip.markers().map((marker) => ({
      label: marker.label,
      timeMs: Math.round(marker.offsetMs),
    })),
    frames: {
      count: frames.length,
      timesMs: frames
        .slice(0, MAX_REPORTED_FRAME_TIMES)
        .map((frame) => Math.round((frame.displayTimestamp - origin) / 1000)),
      timesTruncated: frames.length > MAX_REPORTED_FRAME_TIMES,
    },
  };
}

const getFilmStripState: WebMcpToolDescriptor = {
  name: "get_film_strip_state",
  title: "Get film strip state",
  description:
    "Reports the loaded trace, the film strip settings, where the strip starts and ends, " +
    "what it can start and end at, and when each displayed frame is shown. " +
    "Frame times are in milliseconds from the start of the strip; the range is in milliseconds from the first screenshot. " +
    "`trace` is null until the user loads a trace file.",
  inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true, untrustedContentHint: true },
  execute: () => readState(),
};

const SETTING_KEYS = [
  "intervalMs",
  "start",
  "end",
  "showTimestamps",
  "markers",
  "showMarkers",
] as const;

const updateFilmStripSettings: WebMcpToolDescriptor = {
  name: "update_film_strip_settings",
  title: "Update film strip settings",
  description:
    "Changes which frames the film strip shows and returns the resulting state. " +
    "Pass only the settings to change. The strip on the page updates at once.",
  inputSchema: {
    type: "object",
    properties: {
      intervalMs: {
        type: "integer",
        description: `Show one frame every this many milliseconds, from ${MIN_INTERVAL_MS} to ${MAX_INTERVAL_MS}. 0 shows every screenshot in the trace.`,
      },
      start: {
        type: "string",
        description:
          "What the strip starts at; frame times count from it. One of first-screenshot, navigation-start, " +
          "soft-navigation-start, first-input, mark:<name>, or a time after the first screenshot such as 500ms. " +
          "get_film_strip_state lists the ones this trace has under options.start.",
      },
      end: {
        type: "string",
        description:
          "What the strip ends at. One of last-screenshot, mark:<name>, fcp, lcp, last-layout-shift, " +
          "last-layout-shift:<min score>, or a time after the start such as 1500ms. " +
          "get_film_strip_state lists the ones this trace has under options.end.",
      },
      markers: {
        type: "array",
        items: { type: "string" },
        description:
          "Replaces the markers: lines at exact moments, on the page and in exports. Each is fcp, lcp, mark:<name>, " +
          "layout-shifts, layout-shifts:<min score>, or a time after the start such as 1200ms, optionally followed " +
          "by =<label>. An empty array removes them all.",
      },
      showMarkers: {
        type: "boolean",
        description: "Show the markers on the page and in exports.",
      },
      showTimestamps: {
        type: "boolean",
        description: "Show each frame's time under it, on the page and in exports.",
      },
    },
  },
  annotations: { untrustedContentHint: true },
  execute: reportingErrors((input) => {
    const settings = inject(FilmStripSettingsService);
    const filmStrip = inject(FilmStripService);
    if (!inject(TraceService).currentFile()) throw new ToolError(NO_TRACE_MESSAGE);

    // Check everything first, so a bad value leaves the settings untouched.
    const args = toObject(input);
    const unknownKeys = Object.keys(args).filter(
      (key) => !(SETTING_KEYS as readonly string[]).includes(key),
    );
    if (unknownKeys.length > 0) {
      throw new ToolError(
        `Unknown settings: ${unknownKeys.join(", ")}. The settings are ${SETTING_KEYS.join(", ")}.`,
      );
    }

    const intervalMs = optionalInteger(args, "intervalMs");
    const startText = optionalString(args, "start");
    const endText = optionalString(args, "end");
    const showTimestamps = optionalBoolean(args, "showTimestamps");
    const markerTexts = optionalStrings(args, "markers");
    const showMarkers = optionalBoolean(args, "showMarkers");

    if (
      intervalMs === undefined &&
      startText === undefined &&
      endText === undefined &&
      showTimestamps === undefined &&
      markerTexts === undefined &&
      showMarkers === undefined
    ) {
      throw new ToolError(`Pass at least one setting: ${SETTING_KEYS.join(", ")}.`);
    }

    if (
      intervalMs !== undefined &&
      intervalMs !== 0 &&
      (intervalMs < MIN_INTERVAL_MS || intervalMs > MAX_INTERVAL_MS)
    ) {
      throw new ToolError(
        `intervalMs must be 0 or from ${MIN_INTERVAL_MS} to ${MAX_INTERVAL_MS}. Got ${intervalMs}.`,
      );
    }

    const start = startText === undefined ? settings.start() : parsing(parseStartAnchor, startText);
    const end = endText === undefined ? settings.end() : parsing(parseEndAnchor, endText);
    const maxMs = Math.ceil(filmStrip.totalDurationMs());
    if (start.type === "time" && start.ms > maxMs) {
      throw new ToolError(`A start time must be from 0ms to ${maxMs}ms. Got ${start.ms}ms.`);
    }
    if (end.type === "time" && end.ms <= 0) {
      throw new ToolError("An end time must be more than 0ms after the start.");
    }
    if (startText !== undefined || endText !== undefined) {
      checkResolves(start, end);
    }
    const markers = markerTexts?.map((text) => parsing(parseMarker, text));

    if (intervalMs !== undefined) {
      settings.setUseIntervalFiltering(intervalMs > 0);
      if (intervalMs > 0) settings.setMinIntervalMs(intervalMs);
    }
    if (startText !== undefined) settings.setStart(start);
    if (endText !== undefined) settings.setEnd(end);
    if (showTimestamps !== undefined) settings.setExportShowTimestamps(showTimestamps);
    if (markers !== undefined) settings.setMarkers(markers);
    if (showMarkers !== undefined) settings.setShowMarkers(showMarkers);

    return readState();
  }),
};

const exportFilmStrip: WebMcpToolDescriptor = {
  name: "export_film_strip",
  title: "Export film strip",
  description:
    "Downloads the displayed frames to the user's device and returns the file name, frame count and pixel size. " +
    "png is one image with the frames side by side. gif is an animation with one frame every 500 milliseconds.",
  inputSchema: {
    type: "object",
    properties: {
      format: { type: "string", enum: ["png", "gif"], description: "The file format." },
    },
    required: ["format"],
  },
  execute: reportingErrors((input) => {
    const exportService = inject(FilmStripExportService);
    const filmStrip = inject(FilmStripService);
    const frames = filmStrip.frames();
    if (!inject(TraceService).currentFile()) throw new ToolError(NO_TRACE_MESSAGE);

    const { format } = toObject(input);
    if (format !== "png" && format !== "gif") {
      throw new ToolError(`format must be "png" or "gif". Got ${JSON.stringify(format)}.`);
    }
    if (frames.length === 0) {
      throw new ToolError("The loaded trace has no screenshots, so there is nothing to export.");
    }

    return exportService.download(format, frames, filmStrip.markers()).catch((error: unknown) => {
      throw new ToolError(
        `The export failed. ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  }),
};

/** The tools the app publishes to in-browser agents. */
export const filmStripTools: WebMcpToolDescriptor[] = [
  getFilmStripState,
  updateFilmStripSettings,
  exportFilmStrip,
];

function toObject(input: unknown): Record<string, unknown> {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ToolError("The tool input must be a JSON object.");
  }
  return input as Record<string, unknown>;
}

function optionalInteger(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ToolError(`${key} must be a whole number. Got ${JSON.stringify(value)}.`);
  }
  return value;
}

function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new ToolError(`${key} must be a string. Got ${JSON.stringify(value)}.`);
  }
  return value;
}

function optionalStrings(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new ToolError(`${key} must be an array of strings. Got ${JSON.stringify(value)}.`);
  }
  return value as string[];
}

/** Runs a trace-core parser, turning its error into one the agent sees. */
function parsing<T>(parse: (text: string) => T, text: string): T {
  try {
    return parse(text);
  } catch (error) {
    throw new ToolError(error instanceof Error ? error.message : String(error));
  }
}

/** Fails when the loaded trace does not have the start or the end. Runs in an injection context. */
function checkResolves(start: StartAnchor, end: EndAnchor): void {
  const trace = inject(TraceService).currentParsedTrace();
  if (!trace || trace.screenshots.length === 0) {
    throw new ToolError("The loaded trace has no screenshots, so the strip has no start or end.");
  }
  const options = inject(FilmStripService);
  const range = resolveFilmStripRange(trace, { start, end });
  if (range?.unresolved.includes("start")) {
    throw new ToolError(
      `This trace has no ${describeAnchor(start)}. It can start at ${options.startAnchors().map(formatAnchor).join(", ")}, or a time such as 500ms.`,
    );
  }
  if (range?.unresolved.includes("end")) {
    throw new ToolError(
      `This trace has no ${describeAnchor(end)} after the start. It can end at ${options.endAnchors().map(formatAnchor).join(", ")}, or a time such as 1500ms.`,
    );
  }
}

function optionalBoolean(args: Record<string, unknown>, key: string): boolean | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new ToolError(`${key} must be true or false. Got ${JSON.stringify(value)}.`);
  }
  return value;
}
