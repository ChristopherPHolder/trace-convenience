import { describe, expect, it } from "vite-plus/test";
import {
  describeMarkerSource,
  formatMarker,
  layoutFilmStripMarkers,
  markerEndAnchor,
  markerSourcesIn,
  parseMarker,
  stackLabels,
} from "./markers";
import { NO_MOMENTS, type TraceMoments } from "./moments";

const ORIGIN = 5_000_000;
const at = (ms: number) => ORIGIN + ms * 1000;

/** Frames shown at the given times (ms). */
const framesAtMs = (...offsetsMs: number[]) =>
  offsetsMs.map((ms) => ({ displayTimestamp: at(ms) }));

const trace = (moments: Partial<TraceMoments> = {}) => ({ moments: { ...NO_MOMENTS, ...moments } });

describe("layoutFilmStripMarkers", () => {
  const frames = framesAtMs(0, 100, 200, 300);
  const range = { start: at(0) };

  it("has no markers without frames", () => {
    expect(
      layoutFilmStripMarkers(trace(), [{ source: { type: "time", ms: 10 } }], [], range),
    ).toEqual([]);
  });

  it("places a marker between the frames its time falls between", () => {
    const [marker] = layoutFilmStripMarkers(
      trace({ lcpCandidates: [at(120), at(250)] }),
      [{ source: { type: "lcp" } }],
      frames,
      range,
    );

    expect(marker).toEqual({
      definition: 0,
      label: "LCP",
      timestamp: at(250),
      offsetMs: 250,
      time: "250ms",
      position: 2.5,
      lane: 0,
    });
  });

  it("follows uneven frame times", () => {
    const [marker] = layoutFilmStripMarkers(
      trace(),
      [{ source: { type: "time", ms: 150 } }],
      framesAtMs(0, 100, 500),
      range,
    );

    expect(marker.position).toBe(1.125);
  });

  it("counts times from the start of the strip", () => {
    const [marker] = layoutFilmStripMarkers(
      trace({ firstContentfulPaint: at(180) }),
      [{ source: { type: "fcp" } }],
      framesAtMs(0, 100, 200, 300),
      { start: at(80) },
    );

    expect(marker).toMatchObject({ offsetMs: 100, time: "100ms", label: "FCP", position: 1.8 });
  });

  it("marks every time a mark was set, and every shift over the threshold", () => {
    const markers = layoutFilmStripMarkers(
      trace({
        marks: [
          { name: "tick", timestamp: at(50) },
          { name: "other", timestamp: at(60) },
          { name: "tick", timestamp: at(250) },
        ],
        layoutShifts: [
          { timestamp: at(110), score: 0.004, hadRecentInput: false },
          { timestamp: at(150), score: 0.12, hadRecentInput: false },
        ],
      }),
      [
        { source: { type: "mark", name: "tick" } },
        { source: { type: "layout-shifts", minScore: 0.05 } },
      ],
      frames,
      range,
    );

    expect(markers.map((marker) => [marker.label, marker.offsetMs])).toEqual([
      ["tick", 50],
      ["Shift 0.12", 150],
      ["tick", 250],
    ]);
  });

  it("uses the label it is given", () => {
    const [marker] = layoutFilmStripMarkers(
      trace(),
      [{ source: { type: "time", ms: 100 }, label: " Content stable " }],
      frames,
      range,
    );

    expect(marker.label).toBe("Content stable");
  });

  it("leaves out markers outside the frames", () => {
    const markers = layoutFilmStripMarkers(
      trace(),
      [{ source: { type: "time", ms: 400 } }, { source: { type: "time", ms: 300 } }],
      frames,
      range,
    );

    expect(markers.map((marker) => marker.position)).toEqual([3]);
  });

  it("puts the labels of nearby markers on separate rows", () => {
    const markers = layoutFilmStripMarkers(
      trace(),
      [0, 40, 80, 200].map((ms) => ({ source: { type: "time" as const, ms } })),
      frames,
      range,
    );

    expect(markers.map((marker) => marker.lane)).toEqual([0, 1, 2, 0]);
  });
});

describe("stackLabels", () => {
  it("puts a label on the first row it does not overlap", () => {
    // 0–50 and 40–90 overlap; 100–150 fits after the first; 45 overlaps both.
    expect(
      stackLabels([
        { x: 0, width: 50 },
        { x: 100, width: 50 },
        { x: 40, width: 50 },
        { x: 45, width: 10 },
      ]),
    ).toEqual([0, 0, 1, 2]);
  });
});

describe("markerSourcesIn", () => {
  it("offers what the trace has", () => {
    const sources = markerSourcesIn(
      trace({
        marks: [
          { name: "a", timestamp: 1 },
          { name: "a", timestamp: 2 },
        ],
        firstContentfulPaint: 3,
        lcpCandidates: [4],
        layoutShifts: [{ timestamp: 5, score: 0.1, hadRecentInput: false }],
      }),
    );

    expect(sources.map((source) => formatMarker({ source }))).toEqual([
      "mark:a",
      "fcp",
      "lcp",
      "layout-shifts",
    ]);
    expect(markerSourcesIn(trace())).toEqual([]);
  });
});

describe("markerEndAnchor", () => {
  it("ends on the same moment", () => {
    expect(markerEndAnchor({ type: "lcp" })).toEqual({ type: "lcp" });
    expect(markerEndAnchor({ type: "time", ms: 900 })).toEqual({ type: "time", ms: 900 });
    expect(markerEndAnchor({ type: "layout-shifts", minScore: 0.05 })).toEqual({
      type: "last-layout-shift",
      minScore: 0.05,
    });
  });
});

describe("markers as text", () => {
  it.each(["fcp", "lcp", "mark:hero", "layout-shifts", "layout-shifts:0.05", "1200ms", "lcp=Hero"])(
    "reads and writes %s",
    (text) => {
      expect(formatMarker(parseMarker(text))).toBe(text);
    },
  );

  it.each([
    [{ source: { type: "mark", name: "state=ready" } }, "mark:state\\=ready"],
    [{ source: { type: "mark", name: "a\\b=c" }, label: "x=y" }, "mark:a\\\\b\\=c=x=y"],
  ] as const)("round-trips mark names with = and \\: %j", (definition, text) => {
    expect(formatMarker(definition)).toBe(text);
    expect(parseMarker(text)).toEqual(definition);
  });

  it("rejects a time too large to be a number", () => {
    expect(() => parseMarker(`${"9".repeat(309)}ms`)).toThrow(/too large/);
  });

  it("reads a label with spaces", () => {
    expect(parseMarker("mark:done = Content stable")).toEqual({
      source: { type: "mark", name: "done" },
      label: "Content stable",
    });
  });

  it.each(["", "cls", "mark:", "layout-shifts:x", "12"])("rejects %j", (text) => {
    expect(() => parseMarker(text)).toThrow();
  });

  it("describes sources for people", () => {
    expect(describeMarkerSource({ type: "layout-shifts", minScore: 0.1 })).toBe(
      "layout shifts of 0.1 or more",
    );
  });
});
