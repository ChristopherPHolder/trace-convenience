import { Injectable, computed, inject, signal } from "@angular/core";
import {
  FIRST_SCREENSHOT,
  LAST_SCREENSHOT,
  endAnchorsIn,
  formatAnchor,
  layoutComparison,
  parseTrace,
  startAnchorsIn,
  type EndAnchor,
  type ParsedTrace,
  type PaintTheme,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import { TraceFileError, readTraceFile } from "./read-trace-file";
import { TraceService } from "./trace.service";

/** A comparison has two to four rows. */
export const MAX_COMPARED_TRACES = 4;

/** One trace in the comparison. */
export interface ComparedTrace {
  id: string;
  fileName: string;
  /** The row's heading, such as "Today" or "Cached". */
  label: string;
  trace: ParsedTrace;
}

/** A file that could not be added, and why. */
export interface ComparisonFileError {
  fileName: string;
  message: string;
}

/**
 * The traces being compared and how: rows on one clock, each from its own
 * start event to its own end. Traces stay in the browser, like the loaded one.
 */
@Injectable({
  providedIn: "root",
})
export class ComparisonService {
  private readonly traceService = inject(TraceService);

  private readonly _traces = signal<ComparedTrace[]>([]);
  private readonly _intervalMs = signal(100);
  private readonly _start = signal<StartAnchor>(FIRST_SCREENSHOT);
  private readonly _end = signal<EndAnchor>(LAST_SCREENSHOT);
  private readonly _title = signal("");
  private readonly _theme = signal<PaintTheme>("light");

  readonly traces = this._traces.asReadonly();
  /** Time between columns, in ms. */
  readonly intervalMs = this._intervalMs.asReadonly();
  readonly start = this._start.asReadonly();
  readonly end = this._end.asReadonly();
  /** The line above the rows in the exports. */
  readonly title = this._title.asReadonly();
  /** The exports' colours. */
  readonly theme = this._theme.asReadonly();

  readonly isFull = computed(() => this._traces().length >= MAX_COMPARED_TRACES);

  readonly layout = computed(() =>
    layoutComparison(
      this._traces().map(({ label, trace }) => ({ label, trace })),
      { intervalMs: this._intervalMs(), start: this._start(), end: this._end() },
    ),
  );

  /** The start anchors any of the traces has, each once. */
  readonly startAnchors = computed(() =>
    unique(this._traces().flatMap(({ trace }) => startAnchorsIn(trace))),
  );

  /** The end anchors any of the traces has, each once. */
  readonly endAnchors = computed(() =>
    unique(this._traces().flatMap(({ trace }) => endAnchorsIn(trace))),
  );

  /** Loaded traces already put in the comparison, so a removed one stays removed. */
  private readonly includedLoadedTraces = new Set<string>();

  /**
   * Adds the trace loaded on the upload screen, if there is room. Each loaded
   * trace is added at most once: removing it from the comparison and coming
   * back to the tab does not bring it back.
   */
  includeLoadedTrace(): void {
    const file = this.traceService.currentFile();
    if (!file?.parsedData || this.isFull()) return;
    if (this.includedLoadedTraces.has(file.id)) return;
    this.includedLoadedTraces.add(file.id);
    this.add({
      id: file.id,
      fileName: file.name,
      label: labelFor(file.name),
      trace: file.parsedData,
    });
  }

  /** Reads and adds trace files, up to four traces in all. Returns what could not be added. */
  async addFiles(files: readonly File[]): Promise<ComparisonFileError[]> {
    const errors: ComparisonFileError[] = [];
    for (const file of files) {
      if (this.isFull()) {
        errors.push({
          fileName: file.name,
          message: `A comparison has at most ${MAX_COMPARED_TRACES} traces`,
        });
        continue;
      }
      try {
        const trace = parseTrace(await readTraceFile(file));
        this.add({
          id: crypto.randomUUID(),
          fileName: file.name,
          label: labelFor(file.name),
          trace,
        });
      } catch (error) {
        errors.push({
          fileName: file.name,
          message: error instanceof TraceFileError ? error.message : "Not a Chrome trace",
        });
      }
    }
    return errors;
  }

  setLabel(id: string, label: string): void {
    this._traces.update((traces) =>
      traces.map((trace) => (trace.id === id ? { ...trace, label } : trace)),
    );
  }

  remove(id: string): void {
    this._traces.update((traces) => traces.filter((trace) => trace.id !== id));
  }

  /** Moves a row up (-1) or down (+1). */
  move(id: string, by: -1 | 1): void {
    this._traces.update((traces) => {
      const from = traces.findIndex((trace) => trace.id === id);
      const to = from + by;
      if (from === -1 || to < 0 || to >= traces.length) return traces;
      const next = [...traces];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  }

  setIntervalMs(value: number): void {
    this._intervalMs.set(value);
  }

  setStart(value: StartAnchor): void {
    this._start.set(value);
  }

  setEnd(value: EndAnchor): void {
    this._end.set(value);
  }

  setTitle(value: string): void {
    this._title.set(value);
  }

  setTheme(value: PaintTheme): void {
    this._theme.set(value);
  }

  private add(trace: ComparedTrace): void {
    this._traces.update((traces) => [...traces, trace]);
  }
}

/** A heading from a file name: `cached-run.json` becomes `cached-run`. */
function labelFor(fileName: string): string {
  return fileName.replace(/\.json$/i, "") || fileName;
}

function unique<T extends StartAnchor | EndAnchor>(anchors: T[]): T[] {
  const seen = new Set<string>();
  return anchors.filter((anchor) => {
    const key = formatAnchor(anchor);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
