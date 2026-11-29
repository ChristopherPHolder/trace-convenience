import { TestBed } from "@angular/core/testing";
import { markAt, traceFile, traceWithScreenshotsAt } from "../../testing/trace-fixture";
import { ComparisonService } from "./comparison.service";
import { TraceService } from "./trace.service";

/** A trace file whose content is the given decoded trace. */
const fileOf = (name: string, trace: unknown) =>
  new File([JSON.stringify(trace)], name, { type: "application/json" });

describe("ComparisonService", () => {
  let service: ComparisonService;
  let traceService: TraceService;

  beforeEach(() => {
    service = TestBed.inject(ComparisonService);
    traceService = TestBed.inject(TraceService);
  });

  it("starts with the loaded trace, once", () => {
    traceService.addFile(traceFile("today.json"), traceWithScreenshotsAt([0, 100]));

    service.includeLoadedTrace();
    service.includeLoadedTrace();

    expect(service.traces().map((trace) => [trace.fileName, trace.label])).toEqual([
      ["today.json", "today"],
    ]);
  });

  it("does not bring back a loaded trace that was removed", () => {
    traceService.addFile(traceFile("today.json"), traceWithScreenshotsAt([0, 100]));
    service.includeLoadedTrace();

    service.remove(service.traces()[0].id);
    service.includeLoadedTrace();

    expect(service.traces()).toEqual([]);
  });

  it("adds a newly loaded trace after the first was removed", () => {
    traceService.addFile(traceFile("today.json"), traceWithScreenshotsAt([0, 100]));
    service.includeLoadedTrace();
    service.remove(service.traces()[0].id);

    traceService.clearAll();
    traceService.addFile(traceFile("fixed.json"), traceWithScreenshotsAt([0, 100]));
    service.includeLoadedTrace();

    expect(service.traces().map((trace) => trace.label)).toEqual(["fixed"]);
  });

  it("adds trace files and reports the ones it cannot read", async () => {
    const errors = await service.addFiles([
      fileOf("cached.json", traceWithScreenshotsAt([0, 50])),
      new File(["{"], "broken.json"),
      new File(["{}"], "notes.txt"),
      fileOf("text.json", "just text"),
    ]);

    expect(service.traces().map((trace) => trace.label)).toEqual(["cached"]);
    expect(errors).toEqual([
      { fileName: "broken.json", message: "Invalid JSON format" },
      { fileName: "notes.txt", message: "Only JSON files are accepted" },
      { fileName: "text.json", message: "Not a Chrome trace" },
    ]);
  });

  it("holds at most four traces", async () => {
    const files = [1, 2, 3, 4, 5].map((n) => fileOf(`run-${n}.json`, traceWithScreenshotsAt([0])));

    const errors = await service.addFiles(files);

    expect(service.traces()).toHaveLength(4);
    expect(service.isFull()).toBe(true);
    expect(errors).toEqual([
      { fileName: "run-5.json", message: "A comparison has at most 4 traces" },
    ]);
  });

  it("lays the rows out on one clock from their own start to their own end", async () => {
    await service.addFiles([
      fileOf("today.json", traceWithScreenshotsAt([0, 400, 800], [markAt("done", 700)])),
      fileOf("cached.json", traceWithScreenshotsAt([0, 200, 400], [markAt("done", 250)])),
    ]);
    service.setEnd({ type: "mark", name: "done" });
    service.setIntervalMs(250);

    const layout = service.layout();

    expect(layout.rows.map((row) => [row.label, row.value, row.verdict])).toEqual([
      ["today", "done 700ms", "bad"],
      ["cached", "done 250ms", "good"],
    ]);
    expect(layout.rows.map((row) => row.frames.length)).toEqual([4, 2]);
    expect(layout.columns).toBe(4);
  });

  it("offers the anchors any of the traces has, once each", async () => {
    await service.addFiles([
      fileOf("a.json", traceWithScreenshotsAt([0], [markAt("done", 0)])),
      fileOf("b.json", traceWithScreenshotsAt([0], [markAt("done", 0), markAt("tap", 0)])),
    ]);

    expect(service.endAnchors()).toEqual([
      { type: "last-screenshot" },
      { type: "mark", name: "done" },
      { type: "mark", name: "tap" },
    ]);
  });

  it("renames, reorders and removes rows", async () => {
    await service.addFiles([
      fileOf("a.json", traceWithScreenshotsAt([0])),
      fileOf("b.json", traceWithScreenshotsAt([0])),
    ]);
    const [a, b] = service.traces();

    service.setLabel(a.id, "Today");
    service.move(b.id, -1);
    expect(service.traces().map((trace) => trace.label)).toEqual(["b", "Today"]);

    service.remove(b.id);
    expect(service.traces().map((trace) => trace.label)).toEqual(["Today"]);
  });
});
