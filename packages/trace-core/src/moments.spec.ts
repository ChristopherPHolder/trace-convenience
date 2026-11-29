import { describe, expect, it } from "vite-plus/test";
import { parseTrace } from "./parse-trace";

const MAIN = "MAIN_FRAME";
const IFRAME = "IFRAME";

const momentsOf = (...traceEvents: object[]) => parseTrace({ traceEvents }).moments;

const navigationStart = (ts: number, data: object = {}, frame = MAIN) => ({
  name: "navigationStart",
  cat: "blink.user_timing",
  ph: "R",
  ts,
  args: {
    frame,
    data: {
      documentLoaderURL: "https://example.com/",
      isLoadingMainFrame: true,
      isOutermostMainFrame: true,
      navigationId: "NAV",
      ...data,
    },
  },
});

const mark = (name: string, ts: number, data: object = { callTime: ts }) => ({
  name,
  cat: "blink.user_timing",
  ph: "I",
  ts,
  args: { data },
});

describe("parseTrace moments", () => {
  it("has none in a trace without them", () => {
    expect(momentsOf({ name: "RunTask", ts: 1 })).toEqual({
      navigationStart: null,
      softNavigationStarts: [],
      firstInput: null,
      marks: [],
      firstContentfulPaint: null,
      lcpCandidates: [],
      layoutShifts: [],
    });
  });

  describe("navigation start", () => {
    it("is the main frame's first navigation", () => {
      expect(momentsOf(navigationStart(300), navigationStart(100)).navigationStart).toBe(100);
    });

    it("skips other frames and initial empty documents", () => {
      const moments = momentsOf(
        navigationStart(100, { isOutermostMainFrame: false }, IFRAME),
        navigationStart(150, { documentLoaderURL: "" }),
        navigationStart(160, { documentLoaderURL: "about:blank" }),
        navigationStart(200),
      );

      expect(moments.navigationStart).toBe(200);
    });

    it("falls back to isLoadingMainFrame in older traces", () => {
      const moments = momentsOf(
        navigationStart(100, { isOutermostMainFrame: undefined, isLoadingMainFrame: false }),
        navigationStart(200, { isOutermostMainFrame: undefined }),
      );

      expect(moments.navigationStart).toBe(200);
    });
  });

  it("lists soft navigations in order", () => {
    const moments = momentsOf(
      { name: "SoftNavigationStart", ts: 500 },
      { name: "SoftNavigationStart", ts: 200 },
    );

    expect(moments.softNavigationStarts).toEqual([200, 500]);
  });

  describe("first input", () => {
    it("is the earliest click, tap or key press", () => {
      const moments = momentsOf(
        { name: "EventDispatch", ph: "X", ts: 50, args: { data: { type: "scroll" } } },
        { name: "EventDispatch", ph: "X", ts: 300, args: { data: { type: "click" } } },
        { name: "EventDispatch", ph: "X", ts: 280, args: { data: { type: "pointerdown" } } },
      );

      expect(moments.firstInput).toBe(280);
    });

    it("reads the begin event of an EventTiming pair", () => {
      const moments = momentsOf(
        { name: "EventTiming", ph: "e", ts: 100, args: { data: { type: "keydown" } } },
        { name: "EventTiming", ph: "b", ts: 240, args: { data: { type: "keydown" } } },
        { name: "EventDispatch", ph: "X", ts: 260, args: { data: { type: "keydown" } } },
      );

      expect(moments.firstInput).toBe(240);
    });
  });

  describe("marks", () => {
    it("lists the page's marks in time order", () => {
      const moments = momentsOf(mark("content-stable", 900), mark("tap", 100));

      expect(moments.marks).toEqual([
        { name: "tap", timestamp: 100 },
        { name: "content-stable", timestamp: 900 },
      ]);
    });

    it("leaves out navigation timing, feature usage and measures", () => {
      const moments = momentsOf(
        navigationStart(10),
        { name: "domInteractive", cat: "blink.user_timing,rail", ph: "R", ts: 20, args: {} },
        mark("mark_feature_usage", 30),
        { name: "load", cat: "blink.user_timing", ph: "b", ts: 40, args: {} },
        mark("hero", 50),
      );

      expect(moments.marks.map((m) => m.name)).toEqual(["hero"]);
    });

    it("places a mark with a custom start time from an older Chrome at that time", () => {
      const moments = momentsOf(
        navigationStart(1_000_000),
        mark("hero", 5_000_000, { startTime: 1500, navigationId: "NAV" }),
      );

      expect(moments.marks).toEqual([{ name: "hero", timestamp: 2_500_000 }]);
    });

    it("trusts the timestamp when Chrome records the call time", () => {
      const moments = momentsOf(
        navigationStart(1_000_000),
        mark("hero", 2_500_100, { startTime: 1500, callTime: 5_000_000, navigationId: "NAV" }),
      );

      expect(moments.marks).toEqual([{ name: "hero", timestamp: 2_500_100 }]);
    });
  });

  it("keeps the main frame's first contentful paint", () => {
    const moments = momentsOf(
      navigationStart(10),
      { name: "firstContentfulPaint", ts: 150, args: { frame: IFRAME } },
      { name: "firstContentfulPaint", ts: 300, args: { frame: MAIN } },
    );

    expect(moments.firstContentfulPaint).toBe(300);
  });

  it("keeps the main frame's LCP candidates", () => {
    const lcp = (ts: number, isOutermostMainFrame: boolean) => ({
      name: "largestContentfulPaint::Candidate",
      ts,
      args: { frame: MAIN, data: { isOutermostMainFrame } },
    });

    expect(momentsOf(lcp(300, true), lcp(200, false), lcp(100, true)).lcpCandidates).toEqual([
      100, 300,
    ]);
  });

  it("keeps the main frame's layout shifts with their score", () => {
    const shift = (ts: number, data: object) => ({
      name: "LayoutShift",
      ts,
      args: { frame: MAIN, data },
    });

    const moments = momentsOf(
      shift(400, { is_main_frame: true, weighted_score_delta: 0.2, had_recent_input: true }),
      shift(300, { is_main_frame: false, weighted_score_delta: 0.5 }),
      shift(100, { is_main_frame: true, score: 0.05 }),
    );

    expect(moments.layoutShifts).toEqual([
      { timestamp: 100, score: 0.05, hadRecentInput: false },
      { timestamp: 400, score: 0.2, hadRecentInput: true },
    ]);
  });

  it("matches events without a main-frame flag by their frame", () => {
    const moments = momentsOf(
      navigationStart(10),
      { name: "largestContentfulPaint::Candidate", ts: 100, args: { frame: IFRAME } },
      { name: "largestContentfulPaint::Candidate", ts: 200, args: { frame: MAIN } },
    );

    expect(moments.lcpCandidates).toEqual([200]);
  });
});
