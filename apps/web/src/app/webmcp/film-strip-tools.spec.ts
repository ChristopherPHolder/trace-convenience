import { Injector, provideExperimentalWebMcpTools, type WebMcpToolDescriptor } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import {
  markAt,
  navigationStartAt,
  traceFile,
  traceWithScreenshotsAt,
} from "../../testing/trace-fixture";
import {
  FilmStripExportService,
  type FilmStripExport,
} from "../services/film-strip-export.service";
import { FilmStripSettingsService } from "../services/film-strip-settings.service";
import { FilmStripService } from "../services/film-strip.service";
import { TraceService } from "../services/trace.service";
import { filmStripTools, type FilmStripState, type ToolFailure } from "./film-strip-tools";

describe("filmStripTools", () => {
  let settings: FilmStripSettingsService;
  let traceService: TraceService;

  /** Calls a tool the way Angular does: inside the app's injection context. */
  function call(name: string, input: Record<string, unknown> = {}): unknown {
    const tool = filmStripTools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`No tool named ${name}`);
    return TestBed.runInInjectionContext(() =>
      tool.execute(input, { signal: new AbortController().signal }),
    );
  }

  /** Failures come back as a value: Chrome hides the message of a thrown error. */
  function failure(message: RegExp): ToolFailure {
    return { error: expect.stringMatching(message) as string };
  }

  function loadTrace(
    timesMs: number[] = [0, 100, 200, 300, 400],
    otherEvents: object[] = [],
  ): void {
    traceService.addFile(traceFile("checkout.json"), traceWithScreenshotsAt(timesMs, otherEvents));
  }

  beforeEach(() => {
    settings = TestBed.inject(FilmStripSettingsService);
    traceService = TestBed.inject(TraceService);
  });

  it("publishes three uniquely named tools", () => {
    expect(filmStripTools.map((tool) => tool.name)).toEqual([
      "get_film_strip_state",
      "update_film_strip_settings",
      "export_film_strip",
    ]);
  });

  describe("get_film_strip_state", () => {
    it("reports that no trace is loaded", () => {
      const state = call("get_film_strip_state") as FilmStripState;

      expect(state.trace).toBeNull();
      expect(state.frames).toEqual({ count: 0, timesMs: [], timesTruncated: false });
    });

    it("reports the trace, the settings and the frame times", () => {
      loadTrace();

      expect(call("get_film_strip_state")).toEqual({
        trace: { fileName: "checkout.json", screenshotCount: 5, durationMs: 400 },
        settings: {
          intervalMs: 100,
          start: "first-screenshot",
          end: "last-screenshot",
          showTimestamps: true,
          markers: [],
          showMarkers: true,
        },
        range: { startMs: 0, endMs: 400, unresolved: [] },
        options: { start: ["first-screenshot"], end: ["last-screenshot"], markers: [] },
        markers: [],
        frames: { count: 5, timesMs: [0, 100, 200, 300, 400], timesTruncated: false },
      });
    });

    it("reports intervalMs 0 when the strip shows every screenshot", () => {
      loadTrace([0, 30, 400]);
      settings.setUseIntervalFiltering(false);

      const state = call("get_film_strip_state") as FilmStripState;

      expect(state.settings.intervalMs).toBe(0);
      expect(state.frames.timesMs).toEqual([0, 30, 400]);
    });

    it("caps the frame times of a long strip", () => {
      loadTrace([0, 5000]);
      settings.setMinIntervalMs(10);

      const state = call("get_film_strip_state") as FilmStripState;

      expect(state.frames.count).toBe(501);
      expect(state.frames.timesMs).toHaveLength(200);
      expect(state.frames.timesTruncated).toBe(true);
    });

    it("is marked read-only and as carrying untrusted content", () => {
      const tool = filmStripTools[0];

      expect(tool.annotations).toEqual({ readOnlyHint: true, untrustedContentHint: true });
    });
  });

  describe("update_film_strip_settings", () => {
    it("fails when no trace is loaded", () => {
      expect(call("update_film_strip_settings", { intervalMs: 50 })).toEqual(
        failure(/No trace is loaded/),
      );
    });

    it("sets the interval and returns the new state", () => {
      loadTrace();

      const state = call("update_film_strip_settings", { intervalMs: 200 }) as FilmStripState;

      expect(settings.minIntervalMs()).toBe(200);
      expect(state.settings.intervalMs).toBe(200);
      expect(state.frames.timesMs).toEqual([0, 200, 400]);
    });

    it("shows every screenshot when the interval is 0", () => {
      loadTrace();

      call("update_film_strip_settings", { intervalMs: 0 });

      expect(settings.useIntervalFiltering()).toBe(false);
      // The slider keeps its value for when sampling is turned back on.
      expect(settings.minIntervalMs()).toBe(100);
    });

    it("starts and ends the strip at events in the trace", () => {
      loadTrace([0, 100, 200, 300, 400], [navigationStartAt(-50), markAt("done", 250)]);

      const state = call("update_film_strip_settings", {
        start: "navigation-start",
        end: "mark:done",
      }) as FilmStripState;

      expect(settings.start()).toEqual({ type: "navigation-start" });
      expect(settings.end()).toEqual({ type: "mark", name: "done" });
      expect(state.settings).toMatchObject({ start: "navigation-start", end: "mark:done" });
      expect(state.range).toEqual({ startMs: -50, endMs: 250, unresolved: [] });
      expect(state.options).toEqual({
        start: ["first-screenshot", "navigation-start", "mark:done"],
        end: ["last-screenshot", "mark:done"],
        markers: ["mark:done"],
      });
      // Counted from the navigation start, up to the first step past the mark.
      expect(state.frames.timesMs).toEqual([0, 100, 200, 300]);
    });

    it("takes times for the start and the end", () => {
      loadTrace();

      const state = call("update_film_strip_settings", {
        start: "100ms",
        end: "200ms",
      }) as FilmStripState;

      expect(state.range).toEqual({ startMs: 100, endMs: 300, unresolved: [] });
      expect(state.frames.timesMs).toEqual([0, 100, 200]);
    });

    it("keeps the other end when only one is set", () => {
      loadTrace();
      call("update_film_strip_settings", { end: "200ms" });

      const state = call("update_film_strip_settings", { start: "100ms" }) as FilmStripState;

      expect(state.settings).toMatchObject({ start: "100ms", end: "200ms" });
    });

    it("replaces the markers and reports where they fall", () => {
      loadTrace([0, 100, 200, 300, 400], [markAt("done", 250)]);
      call("update_film_strip_settings", { markers: ["50ms"] });

      const state = call("update_film_strip_settings", {
        markers: ["mark:done=Content stable", "1000ms"],
      }) as FilmStripState;

      expect(settings.markers()).toEqual([
        { source: { type: "mark", name: "done" }, label: "Content stable" },
        { source: { type: "time", ms: 1000 } },
      ]);
      expect(state.settings.markers).toEqual(["mark:done=Content stable", "1000ms"]);
      // 1000ms is past the last frame, so it is not on the strip.
      expect(state.markers).toEqual([{ label: "Content stable", timeMs: 250 }]);
    });

    it("hides the markers", () => {
      loadTrace();

      call("update_film_strip_settings", { showMarkers: false });

      expect(settings.showMarkers()).toBe(false);
    });

    it("toggles the timestamps", () => {
      loadTrace();

      call("update_film_strip_settings", { showTimestamps: false });

      expect(settings.exportShowTimestamps()).toBe(false);
    });

    it.each([
      [{}, /at least one setting/],
      [{ interval: 50 }, /Unknown settings: interval/],
      [{ intervalMs: 5 }, /intervalMs must be 0 or from 10 to 2000/],
      [{ intervalMs: 2500 }, /intervalMs must be 0 or from 10 to 2000/],
      [{ intervalMs: "50" }, /intervalMs must be a whole number/],
      [{ intervalMs: 12.5 }, /intervalMs must be a whole number/],
      [{ showTimestamps: "yes" }, /showTimestamps must be true or false/],
      [{ start: 5 }, /start must be a string/],
      [{ markers: "lcp" }, /markers must be an array of strings/],
      [{ markers: ["cls"] }, /Unknown marker "cls"/],
      [{ start: "lcp" }, /Unknown start "lcp"/],
      [{ end: "soon" }, /Unknown end "soon"/],
      [{ start: "401ms" }, /from 0ms to 400ms/],
      [{ end: "0ms" }, /more than 0ms/],
      [{ start: "navigation-start" }, /no navigation start. It can start at first-screenshot/],
      [{ end: "mark:done" }, /no mark “done” after the start. It can end at last-screenshot/],
    ])("rejects %j", (input, message) => {
      loadTrace();

      expect(call("update_film_strip_settings", input)).toEqual(failure(message));
    });

    it("changes nothing when one value is invalid", () => {
      loadTrace();

      expect(call("update_film_strip_settings", { intervalMs: 500, showTimestamps: "no" })).toEqual(
        failure(/showTimestamps must be true or false/),
      );

      expect(settings.minIntervalMs()).toBe(100);
      expect(settings.exportShowTimestamps()).toBe(true);
    });
  });

  describe("export_film_strip", () => {
    const exported: FilmStripExport = {
      fileName: "film-strip-1.png",
      format: "png",
      frameCount: 5,
      width: 1200,
      height: 250,
    };
    let download: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      download = vi
        .spyOn(TestBed.inject(FilmStripExportService), "download")
        .mockResolvedValue(exported);
    });

    it("downloads the displayed frames and reports the file", async () => {
      loadTrace();

      await expect(call("export_film_strip", { format: "png" })).resolves.toEqual(exported);

      const filmStrip = TestBed.inject(FilmStripService);
      expect(download).toHaveBeenCalledWith("png", filmStrip.frames(), filmStrip.markers());
    });

    it("fails when no trace is loaded", () => {
      expect(call("export_film_strip", { format: "png" })).toEqual(failure(/No trace is loaded/));
      expect(download).not.toHaveBeenCalled();
    });

    it("reports why the export failed", async () => {
      loadTrace();
      download.mockRejectedValue(new Error("The browser could not encode the PNG."));

      await expect(call("export_film_strip", { format: "png" })).resolves.toEqual({
        error: "The export failed. The browser could not encode the PNG.",
      });
    });

    it("fails when the trace has no screenshots", () => {
      loadTrace([]);

      expect(call("export_film_strip", { format: "gif" })).toEqual(failure(/no screenshots/));
    });

    it.each([[{}], [{ format: "jpeg" }], [{ format: 1 }]])("rejects the format in %j", (input) => {
      loadTrace();

      expect(call("export_film_strip", input)).toEqual(failure(/format must be "png" or "gif"/));
      expect(download).not.toHaveBeenCalled();
    });
  });
});

describe("filmStripTools registration", () => {
  const registerTool = vi.fn<(tool: WebMcpToolDescriptor) => Promise<void>>();

  beforeEach(() => {
    registerTool.mockReset().mockResolvedValue();
    Object.defineProperty(document, "modelContext", {
      configurable: true,
      value: { registerTool },
    });
    TestBed.configureTestingModule({
      providers: [provideExperimentalWebMcpTools(filmStripTools)],
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(document, "modelContext");
  });

  it("registers every tool with the browser when the app starts", () => {
    TestBed.inject(Injector);

    expect(registerTool.mock.calls.map(([tool]) => tool.name)).toEqual([
      "get_film_strip_state",
      "update_film_strip_settings",
      "export_film_strip",
    ]);
  });

  it("runs a registered tool against the app's services", () => {
    TestBed.inject(TraceService).addFile(traceFile(), traceWithScreenshotsAt([0, 100]));
    const [[registered]] = registerTool.mock.calls;

    // The browser calls `execute` with no injection context; Angular supplies it.
    const state = registered.execute({}, { signal: new AbortController().signal });

    expect((state as FilmStripState).trace?.screenshotCount).toBe(2);
  });
});
