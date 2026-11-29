import { basename } from "node:path";
import { parseArgs } from "node:util";
import {
  FIRST_SCREENSHOT,
  LAST_SCREENSHOT,
  parseEndAnchor,
  parseMarker,
  parseStartAnchor,
  type EndAnchor,
  type MarkerDefinition,
  type PaintTheme,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import { UsageError } from "./errors";

export type ImageFormat = "png" | "gif";

/** Options both commands take. */
interface CommonOptions {
  start: StartAnchor;
  end: EndAnchor;
  /** 0 shows every screenshot (film strip only). */
  intervalMs: number;
  markers: MarkerDefinition[];
  theme: PaintTheme;
  /** Height of a frame in the PNG, in px; the GIF draws them twice as tall. */
  frameHeight: number;
  /** Where to write the image. Without it, only `--json` output is made. */
  out?: string;
  format: ImageFormat;
  json: boolean;
}

export interface FilmStripCommand extends CommonOptions {
  command: "film-strip";
  trace: string;
  showTimestamps: boolean;
}

export interface CompareCommand extends CommonOptions {
  command: "compare";
  traces: string[];
  labels: string[];
  title?: string;
}

export type Command =
  | FilmStripCommand
  | CompareCommand
  | { command: "help"; topic?: string }
  | { command: "version" };

export const USAGE = `Usage:
  trace-convenience film-strip <trace.json> [options] --out strip.png
  trace-convenience compare <a.json> <b.json> [<c.json> <d.json>] [options] --out compare.png

Traces may be gzipped (.json.gz).

Options:
  --start <anchor>     first-screenshot (default), navigation-start, soft-navigation-start,
                       first-input, mark:<name>, or a time after the first screenshot (500ms)
  --end <anchor>       last-screenshot (default), fcp, lcp, last-layout-shift[:<score>],
                       mark:<name>, or a time after the start (3000ms)
  --interval <ms>      one frame every <ms>; 0 shows every screenshot (film-strip only). Default 100
  --marker <marker>    fcp, lcp, mark:<name>, layout-shifts[:<score>] or a time (1200ms),
                       optionally =<label>. Repeat for more
  --no-timestamps      leave out the time under each frame (film-strip only)
  --label <text>       heading of the next row (compare only). Repeat per trace
  --title <text>       a line above the rows (compare only)
  --theme <theme>      light (default) or dark
  --height <px>        frame height in the PNG. Default 200 (film-strip), 160 (compare)
  --format <format>    png or gif. Defaults to the --out extension, else png
  --out <file>         where to write the image
  --json               print the frame times and resolved event times as JSON
  -h, --help           show this help
  -v, --version        show the version
`;

const OPTIONS = {
  start: { type: "string" },
  end: { type: "string" },
  interval: { type: "string" },
  marker: { type: "string", multiple: true },
  "no-timestamps": { type: "boolean" },
  label: { type: "string", multiple: true },
  title: { type: "string" },
  theme: { type: "string" },
  height: { type: "string" },
  format: { type: "string" },
  out: { type: "string", short: "o" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

/** Reads the command line, without the `node` and script paths. Throws a `UsageError`. */
export function parseCommand(argv: readonly string[]): Command {
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  const [command, ...files] = positionals;

  if (values.version) return { command: "version" };
  if (values.help || command === undefined || command === "help") {
    return { command: "help", topic: command === "help" ? files[0] : command };
  }
  if (command !== "film-strip" && command !== "compare") {
    throw new UsageError(`Unknown command "${command}". Use film-strip or compare.`);
  }

  const common = {
    start: values.start === undefined ? FIRST_SCREENSHOT : parsing(parseStartAnchor, values.start),
    end: values.end === undefined ? LAST_SCREENSHOT : parsing(parseEndAnchor, values.end),
    markers: (values.marker ?? []).map((text) => parsing(parseMarker, text)),
    theme: theme(values.theme),
    out: values.out,
    format: format(values.format, values.out),
    json: values.json ?? false,
  };
  if (common.out === undefined && !common.json) {
    throw new UsageError("Nothing to do: pass --out <file>, --json, or both.");
  }

  if (command === "film-strip") {
    if (files.length !== 1) throw new UsageError("film-strip takes one trace file.");
    for (const option of ["label", "title"] as const) {
      if (values[option] !== undefined) throw new UsageError(`--${option} is for compare.`);
    }
    return {
      command,
      trace: files[0],
      ...common,
      intervalMs: interval(values.interval, 0),
      frameHeight: height(values.height, 200),
      showTimestamps: !values["no-timestamps"],
    };
  }

  if (files.length < 2 || files.length > 4) {
    throw new UsageError("compare takes two to four trace files.");
  }
  if (values["no-timestamps"]) {
    throw new UsageError("--no-timestamps is for film-strip; compare has one axis.");
  }
  const labels = values.label ?? [];
  if (labels.length > files.length) {
    throw new UsageError(`${labels.length} labels for ${files.length} traces.`);
  }
  return {
    command,
    traces: files,
    labels: files.map((file, index) => labels[index] ?? labelFor(file)),
    title: values.title,
    ...common,
    intervalMs: interval(values.interval, 1),
    frameHeight: height(values.height, 160),
  };
}

function parsing<T>(parse: (text: string) => T, text: string): T {
  try {
    return parse(text);
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function interval(text: string | undefined, min: 0 | 1): number {
  if (text === undefined) return 100;
  const value = Number(text.replace(/ms$/, ""));
  if (!Number.isInteger(value) || value < min) {
    throw new UsageError(
      min === 0
        ? `--interval must be a whole number of ms, 0 or more. Got "${text}".`
        : `--interval must be a whole number of ms above 0. Got "${text}".`,
    );
  }
  return value;
}

function height(text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 20 || value > 2000) {
    throw new UsageError(`--height must be a whole number of px from 20 to 2000. Got "${text}".`);
  }
  return value;
}

function theme(text: string | undefined): PaintTheme {
  if (text === undefined || text === "light" || text === "dark") return text ?? "light";
  throw new UsageError(`--theme must be light or dark. Got "${text}".`);
}

function format(text: string | undefined, out: string | undefined): ImageFormat {
  if (text !== undefined) {
    if (text === "png" || text === "gif") return text;
    throw new UsageError(`--format must be png or gif. Got "${text}".`);
  }
  if (out === undefined || /\.png$/i.test(out)) return "png";
  if (/\.gif$/i.test(out)) return "gif";
  throw new UsageError(`Cannot tell the format of ${out}. Name it .png or .gif, or pass --format.`);
}

/** A row heading from a file name: `cached.json.gz` becomes `cached`. */
function labelFor(file: string): string {
  return basename(file).replace(/\.json(\.gz)?$/i, "");
}
