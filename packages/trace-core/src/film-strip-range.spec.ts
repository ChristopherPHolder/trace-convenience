import { describe, expect, it } from "vite-plus/test";
import {
  describeAnchor,
  endAnchorsIn,
  formatAnchor,
  parseEndAnchor,
  parseStartAnchor,
  resolveFilmStripRange,
  startAnchorsIn,
} from "./film-strip-range";
import { NO_MOMENTS, type TraceMoments } from "./moments";
import type { Screenshot } from "./types";

const ORIGIN = 5_000_000;
const at = (ms: number) => ORIGIN + ms * 1000;

const shotsAtMs = (...offsetsMs: number[]): Screenshot[] =>
  offsetsMs.map((ms, i) => ({ timestamp: at(ms), data: `frame${i}`, format: "jpeg" }));

const trace = (moments: Partial<TraceMoments> = {}) => ({
  screenshots: shotsAtMs(0, 500, 1000, 2000),
  moments: { ...NO_MOMENTS, ...moments },
});

/** The range in ms from the first screenshot. */
const rangeMs = (range: ReturnType<typeof resolveFilmStripRange>) =>
  range && {
    startMs: (range.start - ORIGIN) / 1000,
    endMs: (range.end - ORIGIN) / 1000,
    unresolved: range.unresolved,
  };

describe("resolveFilmStripRange", () => {
  it("is null for a trace without screenshots", () => {
    expect(resolveFilmStripRange({ screenshots: [], moments: NO_MOMENTS })).toBeNull();
  });

  it("runs from the first to the last screenshot by default", () => {
    expect(rangeMs(resolveFilmStripRange(trace()))).toEqual({
      startMs: 0,
      endMs: 2000,
      unresolved: [],
    });
  });

  it.each([
    [{ type: "navigation-start" } as const, { navigationStart: at(-120) }, -120],
    [{ type: "soft-navigation-start" } as const, { softNavigationStarts: [at(300), at(900)] }, 300],
    [{ type: "first-input" } as const, { firstInput: at(250) }, 250],
    [{ type: "time", ms: 750 } as const, {}, 750],
  ])("starts at %j", (start, moments, startMs) => {
    expect(rangeMs(resolveFilmStripRange(trace(moments), { start }))?.startMs).toBe(startMs);
  });

  it("starts at the first time a mark was set", () => {
    const moments = {
      marks: [
        { name: "tap", timestamp: at(200) },
        { name: "tap", timestamp: at(600) },
      ],
    };

    const range = resolveFilmStripRange(trace(moments), { start: { type: "mark", name: "tap" } });

    expect(rangeMs(range)?.startMs).toBe(200);
  });

  it.each([
    [{ type: "time", ms: 400 } as const, {}, 650],
    [{ type: "fcp" } as const, { firstContentfulPaint: at(600) }, 600],
    [{ type: "lcp" } as const, { lcpCandidates: [at(700), at(1200)] }, 1200],
    [
      { type: "last-layout-shift", minScore: 0.05 } as const,
      {
        layoutShifts: [
          { timestamp: at(800), score: 0.1, hadRecentInput: false },
          { timestamp: at(1500), score: 0.01, hadRecentInput: true },
        ],
      },
      800,
    ],
    [
      { type: "last-layout-shift" } as const,
      {
        layoutShifts: [
          { timestamp: at(800), score: 0.1, hadRecentInput: false },
          { timestamp: at(1500), score: 0.01, hadRecentInput: true },
        ],
      },
      1500,
    ],
  ])("ends at %j", (end, moments, endMs) => {
    const range = resolveFilmStripRange(trace(moments), { start: { type: "time", ms: 250 }, end });

    expect(rangeMs(range)?.endMs).toBe(endMs);
  });

  it("ends at the first time a mark was set after the start", () => {
    const moments = {
      marks: [
        { name: "done", timestamp: at(100) },
        { name: "done", timestamp: at(1400) },
      ],
    };

    const range = resolveFilmStripRange(trace(moments), {
      start: { type: "time", ms: 500 },
      end: { type: "mark", name: "done" },
    });

    expect(rangeMs(range)?.endMs).toBe(1400);
  });

  it("falls back to the screenshots for anchors the trace does not have", () => {
    const range = resolveFilmStripRange(trace(), {
      start: { type: "navigation-start" },
      end: { type: "mark", name: "done" },
    });

    expect(rangeMs(range)).toEqual({ startMs: 0, endMs: 2000, unresolved: ["start", "end"] });
  });

  it("starts and ends on the only screenshot of a one-screenshot trace", () => {
    const single = { screenshots: shotsAtMs(0), moments: NO_MOMENTS };

    expect(rangeMs(resolveFilmStripRange(single))).toEqual({
      startMs: 0,
      endMs: 0,
      unresolved: [],
    });
  });

  it("does not end before the start", () => {
    const range = resolveFilmStripRange(trace({ lcpCandidates: [at(300)] }), {
      start: { type: "time", ms: 500 },
      end: { type: "lcp" },
    });

    expect(rangeMs(range)).toEqual({ startMs: 500, endMs: 2000, unresolved: ["end"] });
  });
});

describe("startAnchorsIn and endAnchorsIn", () => {
  it("offer only the screenshots for a trace without moments", () => {
    expect(startAnchorsIn(trace())).toEqual([{ type: "first-screenshot" }]);
    expect(endAnchorsIn(trace())).toEqual([{ type: "last-screenshot" }]);
  });

  it("offer what the trace has, one entry per mark name", () => {
    const full = trace({
      navigationStart: at(-100),
      softNavigationStarts: [at(100)],
      firstInput: at(50),
      marks: [
        { name: "tap", timestamp: at(10) },
        { name: "done", timestamp: at(900) },
        { name: "tap", timestamp: at(1000) },
      ],
      firstContentfulPaint: at(400),
      lcpCandidates: [at(700)],
      layoutShifts: [{ timestamp: at(800), score: 0.1, hadRecentInput: false }],
    });

    expect(startAnchorsIn(full).map(formatAnchor)).toEqual([
      "first-screenshot",
      "navigation-start",
      "soft-navigation-start",
      "first-input",
      "mark:tap",
      "mark:done",
    ]);
    expect(endAnchorsIn(full).map(formatAnchor)).toEqual([
      "last-screenshot",
      "mark:tap",
      "mark:done",
      "fcp",
      "lcp",
      "last-layout-shift",
    ]);
  });
});

describe("anchors as text", () => {
  it.each([
    "first-screenshot",
    "navigation-start",
    "soft-navigation-start",
    "first-input",
    "mark:navigation-start",
    "mark:a:b",
    "250ms",
  ])("reads and writes the start %s", (text) => {
    expect(formatAnchor(parseStartAnchor(text))).toBe(text);
  });

  it.each([
    "last-screenshot",
    "fcp",
    "lcp",
    "last-layout-shift",
    "last-layout-shift:0.05",
    "mark:content-stable",
    "3000ms",
  ])("reads and writes the end %s", (text) => {
    expect(formatAnchor(parseEndAnchor(text))).toBe(text);
  });

  it("rejects a time too large to be a number", () => {
    expect(() => parseEndAnchor(`${"9".repeat(309)}ms`)).toThrow(/too large/);
  });

  it("accepts a space before ms and fractions", () => {
    expect(parseStartAnchor(" 12.5 ms")).toEqual({ type: "time", ms: 12.5 });
  });

  it.each(["lcp", "last-screenshot", "500", "-5ms", "mark:"])("rejects the start %j", (text) => {
    expect(() => parseStartAnchor(text)).toThrow();
  });

  it.each(["first-input", "navigation-start", "soon"])("rejects the end %j", (text) => {
    expect(() => parseEndAnchor(text)).toThrow(/Unknown end/);
  });

  it.each(["last-layout-shift:", "last-layout-shift:big", "last-layout-shift:-1"])(
    "rejects the score in %j",
    (text) => {
      expect(() => parseEndAnchor(text)).toThrow(/layout shift score/);
    },
  );

  it("describes anchors for people", () => {
    expect(describeAnchor({ type: "first-input" })).toBe("first click or tap");
    expect(describeAnchor({ type: "mark", name: "hero" })).toBe("mark “hero”");
  });
});
