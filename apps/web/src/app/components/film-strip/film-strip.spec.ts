import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FilmStripComponent } from "./film-strip";
import {
  markAt,
  navigationStartAt,
  traceFile,
  traceWithScreenshotsAt,
} from "../../../testing/trace-fixture";
import { FilmStripExportService } from "../../services/film-strip-export.service";
import { FilmStripSettingsService } from "../../services/film-strip-settings.service";
import { TraceService } from "../../services/trace.service";

describe("FilmStripComponent", () => {
  let component: FilmStripComponent;
  let fixture: ComponentFixture<FilmStripComponent>;
  let settingsService: FilmStripSettingsService;
  let traceService: TraceService;

  /** Replaces the loaded trace. */
  function load(trace: unknown): void {
    traceService.clearAll();
    traceService.addFile(traceFile(), trace);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FilmStripComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(FilmStripComponent);
    component = fixture.componentInstance;
    settingsService = TestBed.inject(FilmStripSettingsService);
    traceService = TestBed.inject(TraceService);

    // Disable interval filtering for tests to get predictable results
    settingsService.setUseIntervalFiltering(false);

    load(traceWithScreenshotsAt([0, 1000, 2000]));
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("screenshots display", () => {
    it("should display screenshots when provided", () => {
      const frames = fixture.nativeElement.querySelectorAll(".film-frame");
      expect(frames.length).toBe(3);
    });

    it("should show empty state when no screenshots", () => {
      load(traceWithScreenshotsAt([]));

      const emptyState = fixture.nativeElement.querySelector(".film-strip-empty");
      expect(emptyState).toBeTruthy();
      expect(emptyState.textContent).toContain("No screenshots found");
    });

    it("should display screenshot count in header", () => {
      const header = fixture.nativeElement.querySelector(".film-strip-header");
      expect(header.textContent).toContain("3 screenshots");
    });
  });

  describe("screenshot selection", () => {
    it("should select screenshot on click", () => {
      const frames = fixture.nativeElement.querySelectorAll(".film-frame");
      frames[1].click();
      fixture.detectChanges();

      expect(component["selectedIndex"]()).toBe(1);
      expect(frames[1].classList.contains("selected")).toBe(true);
    });

    it("should show preview overlay when screenshot selected", () => {
      component["onSelectScreenshot"](0);
      fixture.detectChanges();

      const overlay = fixture.nativeElement.querySelector(".preview-overlay");
      expect(overlay).toBeTruthy();
    });

    it("should close preview when clicking close button", () => {
      component["onSelectScreenshot"](0);
      fixture.detectChanges();

      const closeBtn = fixture.nativeElement.querySelector('button[aria-label="Close preview"]');
      closeBtn.click();
      fixture.detectChanges();

      expect(component["selectedIndex"]()).toBeNull();
    });
  });

  describe("navigation", () => {
    beforeEach(() => {
      component["onSelectScreenshot"](1);
      fixture.detectChanges();
    });

    it("should navigate to previous screenshot", () => {
      component["onNavigatePrevious"]();
      expect(component["selectedIndex"]()).toBe(0);
    });

    it("should navigate to next screenshot", () => {
      component["onNavigateNext"]();
      expect(component["selectedIndex"]()).toBe(2);
    });

    it("should not navigate before first screenshot", () => {
      component["selectedIndex"].set(0);
      component["onNavigatePrevious"]();
      expect(component["selectedIndex"]()).toBe(0);
    });

    it("should not navigate after last screenshot", () => {
      component["selectedIndex"].set(2);
      component["onNavigateNext"]();
      expect(component["selectedIndex"]()).toBe(2);
    });

    it("should navigate with arrow keys", () => {
      const event = new KeyboardEvent("keydown", { key: "ArrowRight" });
      component["onKeydown"](event);
      expect(component["selectedIndex"]()).toBe(2);

      const leftEvent = new KeyboardEvent("keydown", { key: "ArrowLeft" });
      component["onKeydown"](leftEvent);
      expect(component["selectedIndex"]()).toBe(1);
    });

    it("should close preview with Escape key", () => {
      const event = new KeyboardEvent("keydown", { key: "Escape" });
      component["onKeydown"](event);
      expect(component["selectedIndex"]()).toBeNull();
    });
  });

  describe("fullscreen mode", () => {
    it("should toggle fullscreen mode", () => {
      expect(component["isFullscreen"]()).toBe(false);

      component["onToggleFullscreen"]();
      expect(component["isFullscreen"]()).toBe(true);

      component["onToggleFullscreen"]();
      expect(component["isFullscreen"]()).toBe(false);
    });

    it("should toggle fullscreen with F key", () => {
      component["onSelectScreenshot"](0);

      const event = new KeyboardEvent("keydown", { key: "f" });
      component["onKeydown"](event);
      expect(component["isFullscreen"]()).toBe(true);
    });
  });

  describe("download", () => {
    it("should export the displayed frames in the selected format", async () => {
      const download = vi
        .spyOn(TestBed.inject(FilmStripExportService), "download")
        .mockResolvedValue({
          fileName: "film-strip-1.gif",
          format: "gif",
          frameCount: 3,
          width: 100,
          height: 100,
        });
      component["selectFormat"]("gif");

      await component["onDownload"]();

      expect(download).toHaveBeenCalledWith("gif", component["screenshotsWithMetadata"](), []);
    });

    it("should not export an empty strip", async () => {
      const download = vi.spyOn(TestBed.inject(FilmStripExportService), "download");
      load(traceWithScreenshotsAt([]));

      await component["onDownload"]();

      expect(download).not.toHaveBeenCalled();
    });
  });

  describe("computed properties", () => {
    it("should compute hasScreenshots correctly", () => {
      expect(component["hasScreenshots"]()).toBe(true);

      load(traceWithScreenshotsAt([]));
      expect(component["hasScreenshots"]()).toBe(false);
    });

    it("should compute screenshotsWithMetadata", () => {
      const metadata = component["screenshotsWithMetadata"]();

      expect(metadata.length).toBe(3);
      expect(metadata[0].index).toBe(0);
      expect(metadata[0].dataUri).toContain("data:image/jpeg;base64,");
      expect(metadata[1].delta).toBeGreaterThan(0);
    });

    it("should compute selectedScreenshot", () => {
      expect(component["selectedScreenshot"]()).toBeNull();

      component["onSelectScreenshot"](1);
      const selected = component["selectedScreenshot"]();

      expect(selected).toBeTruthy();
      expect(selected?.index).toBe(1);
    });
  });

  describe("accessibility", () => {
    it("should have proper ARIA labels on frames", () => {
      const frame = fixture.nativeElement.querySelector(".film-frame");
      expect(frame.getAttribute("aria-label")).toContain("Screenshot at");
      expect(frame.getAttribute("role")).toBe("button");
      expect(frame.getAttribute("tabindex")).toBe("0");
    });

    it("should handle keyboard events on frames", () => {
      const frame = fixture.nativeElement.querySelector(".film-frame");

      const enterEvent = new KeyboardEvent("keydown", { key: "Enter" });
      frame.dispatchEvent(enterEvent);
      fixture.detectChanges();

      expect(component["selectedIndex"]()).toBe(0);
    });

    it("should have proper dialog role on preview", () => {
      component["onSelectScreenshot"](0);
      fixture.detectChanges();

      const overlay = fixture.nativeElement.querySelector(".preview-overlay");
      expect(overlay.getAttribute("role")).toBe("dialog");
      expect(overlay.getAttribute("aria-modal")).toBe("true");
    });
  });

  describe("metadata display", () => {
    it("should display relative time for each screenshot", () => {
      const frameInfo: NodeListOf<Element> = fixture.nativeElement.querySelectorAll(".frame-info");
      expect(frameInfo.length).toBe(3);

      const times = Array.from(frameInfo).map(
        (info: Element) => info.querySelector(".frame-time")?.textContent,
      );
      expect(times.every((time) => !!time && time.length > 0)).toBe(true);
    });

    it("should display time delta for screenshots after the first", () => {
      const deltas = fixture.nativeElement.querySelectorAll(".frame-delta");
      // First screenshot shouldn't have delta
      expect(deltas.length).toBe(2);
    });

    it("should display total duration in header", () => {
      const header = fixture.nativeElement.querySelector(".film-strip-header");
      expect(header.textContent).toContain("2.00s");
    });
  });

  describe("markers", () => {
    const markers = () =>
      Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(".strip-marker"),
      );

    it("draws a line with its label and time at the marker's place", () => {
      settingsService.setMarkers([
        { source: { type: "time", ms: 500 }, label: "Stable" },
        { source: { type: "time", ms: 9000 } },
      ]);
      fixture.detectChanges();

      expect(markers()).toHaveLength(1);
      expect(markers()[0].textContent).toContain("Stable · 500ms");
      expect(markers()[0].getAttribute("aria-label")).toBe("Stable at 500ms");
      // Halfway between the centres of the first two of three frames.
      expect(parseFloat(markers()[0].style.left)).toBeCloseTo(33.33, 1);
    });

    it("hides the markers when they are turned off", () => {
      settingsService.setMarkers([{ source: { type: "time", ms: 500 } }]);
      settingsService.setShowMarkers(false);
      fixture.detectChanges();

      expect(markers()).toHaveLength(0);
    });
  });

  describe("start and end", () => {
    const header = () =>
      (fixture.nativeElement as HTMLElement).querySelector(".film-strip-header")!.textContent;
    const notices = () =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll("pb-notice")).map(
        (notice) => notice.textContent?.trim(),
      );

    it("says what 0 ms stands for and how long the strip runs", () => {
      load(
        traceWithScreenshotsAt([0, 1000, 2000], [navigationStartAt(-250), markAt("done", 1500)]),
      );
      settingsService.setStart({ type: "navigation-start" });
      settingsService.setEnd({ type: "mark", name: "done" });
      fixture.detectChanges();

      expect(header()).toContain("0 ms = navigation start");
      expect(header()).toContain("1.75s");
      expect(notices()).toEqual([]);
    });

    it("explains when the trace does not have the chosen events", () => {
      settingsService.setStart({ type: "first-input" });
      settingsService.setEnd({ type: "lcp" });
      fixture.detectChanges();

      expect(notices()).toEqual([
        "This trace has no first click or tap, so the strip starts at the first screenshot.",
        "This trace has no last LCP candidate after the start, so the strip ends at the last screenshot.",
      ]);
      expect(header()).not.toContain("0 ms =");
    });
  });
});
