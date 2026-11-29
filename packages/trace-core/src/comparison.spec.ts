import { describe, expect, it } from "vite-plus/test";
import { layoutComparison, shortEndLabel } from "./comparison";
import { NO_MOMENTS, type TraceMoments } from "./moments";
import type { Screenshot } from "./types";

const ORIGIN = 5_000_000;
const at = (ms: number) => ORIGIN + ms * 1000;

const shotsAtMs = (...offsetsMs: number[]): Screenshot[] =>
  offsetsMs.map((ms, i) => ({ timestamp: at(ms), data: `frame${i}`, format: "jpeg" }));

const trace = (shots: Screenshot[], moments: Partial<TraceMoments> = {}) => ({
  screenshots: shots,
  moments: { ...NO_MOMENTS, ...moments },
});

describe("layoutComparison", () => {
  const today = trace(shotsAtMs(0, 100, 900, 1800), {
    navigationStart: at(-100),
    marks: [{ name: "content-stable", timestamp: at(1600) }],
  });
  const cached = trace(shotsAtMs(0, 300, 700), {
    navigationStart: at(50),
    marks: [{ name: "content-stable", timestamp: at(650) }],
  });

  const layout = layoutComparison(
    [
      { label: "Today", trace: today },
      { label: "Cached", trace: cached },
    ],
    {
      intervalMs: 500,
      start: { type: "navigation-start" },
      end: { type: "mark", name: "content-stable" },
    },
  );

  it("starts every row at its own start event, on one clock", () => {
    const [todayRow, cachedRow] = layout.rows;

    expect(todayRow.frames.map((frame) => frame.relativeTime)).toEqual([
      "0ms",
      "500ms",
      "1.00s",
      "1.50s",
      "2.00s",
    ]);
    expect(cachedRow.frames.map((frame) => frame.relativeTime)).toEqual(["0ms", "500ms", "1.00s"]);
  });

  it("ends every row at its own end, so the faster one is shorter", () => {
    const [todayRow, cachedRow] = layout.rows;

    expect(todayRow.durationMs).toBe(1700);
    expect(todayRow.endColumn).toBe(3.4);
    expect(cachedRow.durationMs).toBe(600);
    expect(cachedRow.endColumn).toBe(1.2);
    expect(layout.columns).toBe(5);
  });

  it("gives each row a value from its end, good or bad against the others", () => {
    expect(layout.rows.map((row) => [row.value, row.verdict])).toEqual([
      ["content stable 1.70s", "bad"],
      ["content stable 600ms", "good"],
    ]);
  });

  it("labels the axis at round times", () => {
    expect(layout.ticks).toEqual([
      { column: 0, label: "0ms" },
      { column: 1, label: "500ms" },
      { column: 2, label: "1.00s" },
      { column: 3, label: "1.50s" },
      { column: 4, label: "2.00s" },
    ]);
  });

  it("labels fewer columns on a long axis", () => {
    const long = layoutComparison([{ label: "Long", trace: trace(shotsAtMs(0, 3000)) }], {
      intervalMs: 100,
    });

    expect(long.columns).toBe(31);
    expect(long.ticks.filter((tick) => tick.label).map((tick) => tick.label)).toEqual([
      "0ms",
      "500ms",
      "1.00s",
      "1.50s",
      "2.00s",
      "2.50s",
      "3.00s",
    ]);
  });

  it("leaves rows neutral when they tie or stand alone", () => {
    const tie = layoutComparison(
      [
        { label: "A", trace: trace(shotsAtMs(0, 500)) },
        { label: "B", trace: trace(shotsAtMs(0, 500)) },
      ],
      { intervalMs: 100 },
    );
    const alone = layoutComparison([{ label: "A", trace: trace(shotsAtMs(0, 500)) }], {
      intervalMs: 100,
    });

    expect(tie.rows.map((row) => row.verdict)).toEqual(["neutral", "neutral"]);
    expect(alone.rows[0].verdict).toBe("neutral");
  });

  it("keeps the middle rows neutral", () => {
    const three = layoutComparison(
      [300, 200, 100].map((ms) => ({ label: `${ms}`, trace: trace(shotsAtMs(0, ms)) })),
      { intervalMs: 100 },
    );

    expect(three.rows.map((row) => row.verdict)).toEqual(["bad", "neutral", "good"]);
  });

  it("keeps a row without screenshots, empty", () => {
    const withEmpty = layoutComparison(
      [
        { label: "A", trace: trace(shotsAtMs(0, 500)) },
        { label: "Empty", trace: trace([]) },
      ],
      { intervalMs: 100 },
    );

    expect(withEmpty.rows[1]).toMatchObject({
      frames: [],
      range: null,
      value: "no screenshots",
      verdict: "neutral",
    });
  });

  it("samples a row with one screenshot on the shared clock", () => {
    const single = layoutComparison(
      [{ label: "One", trace: trace(shotsAtMs(500), { navigationStart: at(0) }) }],
      { intervalMs: 100, start: { type: "navigation-start" } },
    );

    expect(single.rows[0].frames.map((frame) => frame.relativeTime)).toEqual([
      "0ms",
      "100ms",
      "200ms",
      "300ms",
      "400ms",
      "500ms",
    ]);
    expect(single.rows[0].endColumn).toBe(5);
  });

  it("says when a row falls back, and leaves it out of the comparison", () => {
    const fallback = layoutComparison(
      [
        { label: "Today", trace: today },
        { label: "No mark", trace: trace(shotsAtMs(0, 100), { navigationStart: at(0) }) },
        { label: "Cached", trace: cached },
      ],
      {
        intervalMs: 100,
        start: { type: "navigation-start" },
        end: { type: "mark", name: "content-stable" },
      },
    );

    expect(fallback.rows.map((row) => [row.value, row.verdict])).toEqual([
      ["content stable 1.70s", "bad"],
      ["last frame 100ms · no mark “content-stable”", "neutral"],
      ["content stable 600ms", "good"],
    ]);
  });

  it("places markers on every row", () => {
    const marked = layoutComparison([{ label: "Today", trace: today }], {
      intervalMs: 500,
      start: { type: "navigation-start" },
      markers: [{ source: { type: "mark", name: "content-stable" } }],
    });

    expect(marked.rows[0].markers.map((marker) => marker.position)).toEqual([3.4]);
  });

  it("raises the interval when the longest row would not fit", () => {
    // 300 s at 50 ms needs 6001 columns; 100 ms needs 3001, which fits.
    const long = layoutComparison([{ label: "Long", trace: trace(shotsAtMs(0, 300_000)) }], {
      intervalMs: 50,
    });

    expect(long.requestedIntervalMs).toBe(50);
    expect(long.intervalMs).toBe(100);
    expect(long.columns).toBe(3001);
    expect(long.rows[0].endColumn).toBe(3000);
  });

  it("needs an interval", () => {
    expect(() => layoutComparison([], { intervalMs: 0 })).toThrow(/interval/);
  });
});

describe("shortEndLabel", () => {
  it.each([
    [undefined, "last frame"],
    [{ type: "mark", name: "content_stable" } as const, "content stable"],
    [{ type: "lcp" } as const, "LCP"],
    [{ type: "time", ms: 100 } as const, "end"],
  ])("names %j %s", (end, label) => {
    expect(shortEndLabel(end)).toBe(label);
  });
});
