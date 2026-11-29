import { TestBed } from "@angular/core/testing";
import {
  markAt,
  navigationStartAt,
  traceFile,
  traceWithScreenshotsAt,
} from "../../testing/trace-fixture";
import { FilmStripSettingsService } from "./film-strip-settings.service";
import { FilmStripService } from "./film-strip.service";
import { TraceService } from "./trace.service";

describe("FilmStripService", () => {
  let service: FilmStripService;
  let settings: FilmStripSettingsService;
  let traceService: TraceService;

  beforeEach(() => {
    service = TestBed.inject(FilmStripService);
    settings = TestBed.inject(FilmStripSettingsService);
    traceService = TestBed.inject(TraceService);
    settings.setUseIntervalFiltering(false);
  });

  it("has no frames until a trace is loaded", () => {
    expect(service.screenshots()).toEqual([]);
    expect(service.frames()).toEqual([]);
    expect(service.totalDurationMs()).toBe(0);
  });

  it("shows every screenshot of the loaded trace", () => {
    traceService.addFile(traceFile(), traceWithScreenshotsAt([0, 100, 250]));

    expect(service.frames().map((frame) => frame.relativeTime)).toEqual(["0ms", "100ms", "250ms"]);
    expect(service.totalDurationMs()).toBe(250);
  });

  it("re-samples the frames when interval sampling is on", () => {
    traceService.addFile(traceFile(), traceWithScreenshotsAt([0, 100, 250]));

    settings.setUseIntervalFiltering(true);
    settings.setMinIntervalMs(50);

    expect(service.frames().map((frame) => frame.relativeTime)).toEqual([
      "0ms",
      "50ms",
      "100ms",
      "150ms",
      "200ms",
      "250ms",
    ]);
  });

  it("starts and ends the strip at the chosen events", () => {
    traceService.addFile(
      traceFile(),
      traceWithScreenshotsAt([0, 100, 200, 300, 400], [markAt("tap", 150), markAt("done", 320)]),
    );

    settings.setStart({ type: "mark", name: "tap" });
    settings.setEnd({ type: "mark", name: "done" });

    // One frame of context on each side: the screen at the tap and once done.
    expect(service.frames().map((frame) => frame.data)).toEqual([
      "frame1",
      "frame2",
      "frame3",
      "frame4",
    ]);
    expect(service.frames().map((frame) => frame.relativeTime)).toEqual([
      "-50ms",
      "50ms",
      "150ms",
      "250ms",
    ]);
  });

  it("lists the start and end events the trace has", () => {
    traceService.addFile(
      traceFile(),
      traceWithScreenshotsAt([0, 100], [navigationStartAt(-20), markAt("tap", 50)]),
    );

    expect(service.startAnchors()).toEqual([
      { type: "first-screenshot" },
      { type: "navigation-start" },
      { type: "mark", name: "tap" },
    ]);
    expect(service.endAnchors()).toEqual([
      { type: "last-screenshot" },
      { type: "mark", name: "tap" },
    ]);
  });

  it("says which interval reaches the end when the frame cap cuts the strip short", () => {
    traceService.addFile(traceFile(), traceWithScreenshotsAt([0, 600_000]));
    settings.setUseIntervalFiltering(true);
    settings.setMinIntervalMs(100);

    expect(service.frames()).toHaveLength(5000);
    expect(service.intervalToReachEnd()).toBe(200);

    settings.setMinIntervalMs(200);
    expect(service.intervalToReachEnd()).toBeNull();
  });

  it("falls back to the screenshots for events the trace does not have", () => {
    traceService.addFile(traceFile(), traceWithScreenshotsAt([0, 100]));

    settings.setStart({ type: "navigation-start" });

    expect(service.range()?.unresolved).toEqual(["start"]);
    expect(service.frames().map((frame) => frame.relativeTime)).toEqual(["0ms", "100ms"]);
  });
});
