/** Traces start at an arbitrary timestamp, in microseconds. */
const TRACE_START = 5_000_000;

/**
 * A decoded trace with one `Screenshot` event at each of the given times (ms),
 * and any other events, such as `markAt` and `navigationStartAt`.
 */
export function traceWithScreenshotsAt(
  timesMs: readonly number[],
  otherEvents: readonly object[] = [],
): unknown {
  return {
    traceEvents: [
      ...timesMs.map((ms, index) => ({
        name: "Screenshot",
        cat: "disabled-by-default-devtools.screenshot",
        ts: TRACE_START + ms * 1000,
        args: { snapshot: `frame${index}` },
      })),
      ...otherEvents,
    ],
  };
}

/** A `performance.mark(name)` at `ms`, on the clock of `traceWithScreenshotsAt`. */
export function markAt(name: string, ms: number): object {
  const ts = TRACE_START + ms * 1000;
  return { name, cat: "blink.user_timing", ph: "I", ts, args: { data: { callTime: ts } } };
}

/** The main frame's navigation start at `ms`, on the clock of `traceWithScreenshotsAt`. */
export function navigationStartAt(ms: number): object {
  return {
    name: "navigationStart",
    cat: "blink.user_timing",
    ph: "R",
    ts: TRACE_START + ms * 1000,
    args: {
      frame: "MAIN",
      data: { documentLoaderURL: "https://example.com/", isOutermostMainFrame: true },
    },
  };
}

export function traceFile(name = "trace.json"): File {
  return new File(["{}"], name, { type: "application/json" });
}

/**
 * A decoded trace whose main thread runs one task per `[startMs, durationMs]`
 * pair, each with a function call that takes the first half of it. The trace
 * starts at the first task.
 */
export function traceWithTasksAt(tasks: readonly (readonly [number, number])[]): unknown {
  const event = (name: string, startMs: number, durationMs: number) => ({
    name,
    ph: "X",
    pid: 1,
    tid: 1,
    ts: 5_000_000 + startMs * 1000,
    dur: durationMs * 1000,
  });

  return {
    traceEvents: [
      { name: "thread_name", ph: "M", pid: 1, tid: 1, args: { name: "CrRendererMain" } },
      ...tasks.flatMap(([startMs, durationMs]) => [
        event("RunTask", startMs, durationMs),
        event("FunctionCall", startMs, durationMs / 2),
      ]),
    ],
  };
}
