import { ComponentFixture, TestBed } from "@angular/core/testing";
import { markAt, traceFile, traceWithScreenshotsAt } from "../../../testing/trace-fixture";
import { ComparisonExportService } from "../../services/comparison-export.service";
import { ComparisonService } from "../../services/comparison.service";
import { TraceService } from "../../services/trace.service";
import { TraceComparisonComponent } from "./trace-comparison";

const fileOf = (name: string, trace: unknown) =>
  new File([JSON.stringify(trace)], name, { type: "application/json" });

describe("TraceComparisonComponent", () => {
  let fixture: ComponentFixture<TraceComparisonComponent>;
  let element: HTMLElement;
  let comparison: ComparisonService;

  const rows = () => Array.from(element.querySelectorAll<HTMLElement>(".comparison-row"));

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TraceComparisonComponent],
    }).compileComponents();
    TestBed.inject(TraceService).addFile(
      traceFile("today.json"),
      traceWithScreenshotsAt([0, 100, 200, 300], [markAt("done", 250)]),
    );
    comparison = TestBed.inject(ComparisonService);

    fixture = TestBed.createComponent(TraceComparisonComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it("starts with the loaded trace and asks for another", () => {
    expect(rows()).toHaveLength(1);
    expect(element.querySelector("pb-notice")?.textContent).toContain("Add one more trace");
  });

  it("shows each row's frames in shared columns, its value and its end", async () => {
    await comparison.addFiles([
      fileOf("cached.json", traceWithScreenshotsAt([0, 100], [markAt("done", 120)])),
    ]);
    comparison.setEnd({ type: "mark", name: "done" });
    fixture.detectChanges();

    const [today, cached] = rows();
    expect(today.querySelectorAll(".cell")).toHaveLength(4);
    expect(cached.querySelectorAll(".cell")).toHaveLength(3);
    expect(today.querySelector(".row-value")?.textContent?.trim()).toBe("done 250ms");
    expect(cached.querySelector(".row-value")?.textContent?.trim()).toBe("done 120ms");
    expect(cached.querySelector(".row-value")?.getAttribute("class")).toContain("done");
    expect(today.querySelector(".row-value")?.classList).toContain("bad");
    expect(cached.querySelector<HTMLElement>(".row-end")?.style.getPropertyValue("--end")).toBe(
      "1.2",
    );
    expect(element.querySelector("pb-notice")).toBeNull();
  });

  it("puts one labelled axis under the rows", () => {
    const labels = Array.from(element.querySelectorAll(".tick.labelled")).map((tick) =>
      tick.textContent?.trim(),
    );

    expect(labels).toEqual(["0ms", "100ms", "200ms", "300ms"]);
  });

  it("says when the interval was raised to fit long rows", async () => {
    await comparison.addFiles([fileOf("long.json", traceWithScreenshotsAt([0, 300_000]))]);
    comparison.setIntervalMs(50);
    fixture.detectChanges();

    expect(element.querySelector("pb-notice")?.textContent).toContain(
      "too long for 50 ms columns, so they use 100 ms",
    );
  });

  it("renames a row from its heading", () => {
    const input = element.querySelector<HTMLInputElement>(".row-label")!;
    input.value = "Today";
    input.dispatchEvent(new Event("input"));

    expect(comparison.traces()[0].label).toBe("Today");
  });

  it("downloads in the chosen format and reports a failure", async () => {
    const download = vi
      .spyOn(TestBed.inject(ComparisonExportService), "download")
      .mockRejectedValue(new Error("No canvas."));
    const select = element.querySelector<HTMLSelectElement>("#comparison-format")!;
    select.value = "gif";
    select.dispatchEvent(new Event("change"));

    await fixture.componentInstance["onDownload"]();
    fixture.detectChanges();

    expect(download).toHaveBeenCalledWith("gif");
    expect(element.querySelector('pb-notice[kind="error"]')?.textContent).toContain(
      "The export failed. No canvas.",
    );
  });
});
