import { ComponentFixture, TestBed } from "@angular/core/testing";
import {
  markAt,
  navigationStartAt,
  traceFile,
  traceWithScreenshotsAt,
} from "../../../testing/trace-fixture";
import { FilmStripSettingsService } from "../../services/film-strip-settings.service";
import { TraceService } from "../../services/trace.service";
import { FilmStripSettingsDialogComponent } from "./film-strip-settings-dialog";

describe("FilmStripSettingsDialogComponent", () => {
  let fixture: ComponentFixture<FilmStripSettingsDialogComponent>;
  let settings: FilmStripSettingsService;
  let element: HTMLElement;

  const select = (id: string) => element.querySelector<HTMLSelectElement>(`#${id}`)!;
  const optionLabels = (id: string) =>
    Array.from(select(id).options).map((option) => option.textContent?.trim());
  const clickButton = (text: string) => {
    Array.from(element.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.trim() === text)!
      .click();
    fixture.detectChanges();
  };
  const choose = (id: string, value: string) => {
    select(id).value = value;
    select(id).dispatchEvent(new Event("change"));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FilmStripSettingsDialogComponent],
    }).compileComponents();
    settings = TestBed.inject(FilmStripSettingsService);
    TestBed.inject(TraceService).addFile(
      traceFile(),
      traceWithScreenshotsAt(
        [0, 100, 200, 300],
        [navigationStartAt(-40), markAt("tap", 50), markAt("done", 250)],
      ),
    );
    settings.open();

    fixture = TestBed.createComponent(FilmStripSettingsDialogComponent);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });

  it("offers only the start and end events the trace has", () => {
    expect(optionLabels("start-anchor")).toEqual([
      "First screenshot",
      "Navigation start",
      "User timing mark",
      "A time after the first screenshot",
    ]);
    expect(optionLabels("end-anchor")).toEqual([
      "Last screenshot",
      "A time after the start",
      "User timing mark",
    ]);
  });

  it("starts at a mark picked by name", () => {
    choose("start-anchor", "mark");
    expect(settings.start()).toEqual({ type: "mark", name: "tap" });

    choose("start-mark", "done");
    expect(settings.start()).toEqual({ type: "mark", name: "done" });
  });

  it("ends a time after the start, beginning from the strip's length", () => {
    settings.setStart({ type: "navigation-start" });
    fixture.detectChanges();

    choose("end-anchor", "time");

    expect(settings.end()).toEqual({ type: "time", ms: 340 });
    const input = element.querySelector<HTMLInputElement>("#end-time-input")!;
    input.value = "120";
    input.dispatchEvent(new Event("input"));
    expect(settings.end()).toEqual({ type: "time", ms: 120 });
  });

  it("adds a marker with a label, ends the strip on it and removes it", () => {
    choose("new-marker-type", "mark");
    choose("new-marker-mark", "done");
    const label = element.querySelector<HTMLInputElement>("#new-marker-label")!;
    label.value = "Content stable";
    label.dispatchEvent(new Event("input"));
    clickButton("Add marker");

    expect(settings.markers()).toEqual([
      { source: { type: "mark", name: "done" }, label: "Content stable" },
    ]);
    expect(element.querySelector(".marker-row")?.textContent).toContain(
      "Content stable (mark “done”)",
    );

    clickButton("End here");
    expect(settings.end()).toEqual({ type: "mark", name: "done" });
    expect(element.querySelector(".marker-row")?.textContent).toContain("Strip ends here");

    element.querySelector<HTMLButtonElement>('[aria-label^="Remove marker"]')!.click();
    fixture.detectChanges();
    expect(settings.markers()).toEqual([]);
  });

  it("offers markers only for what the trace has", () => {
    expect(optionLabels("new-marker-type")).toEqual(["User timing mark", "A time after the start"]);
  });

  it("keeps showing a choice the trace does not have", () => {
    settings.setEnd({ type: "lcp" });
    fixture.detectChanges();

    expect(optionLabels("end-anchor")).toContain("Last LCP candidate");
    expect(select("end-anchor").value).toBe("lcp");
  });
});
