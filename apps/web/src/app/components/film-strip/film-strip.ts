import { Component, ChangeDetectionStrategy, signal, computed, inject } from "@angular/core";
import {
  describeAnchor,
  formatTimestamp,
  MAX_SAMPLED_FRAMES,
  toDataUri,
  type FilmStripMarker,
} from "@trace-convenience/trace-core";
import { FilmStripExportService } from "../../services/film-strip-export.service";
import { FilmStripSettingsService } from "../../services/film-strip-settings.service";
import { FilmStripService } from "../../services/film-strip.service";
import { PbBadge, PbButton, PbDescription, PbIconButton, PbNotice } from "../../design-system";

/** The film strip of the loaded trace, with its preview and download. */
@Component({
  selector: "app-film-strip",
  imports: [PbBadge, PbButton, PbDescription, PbIconButton, PbNotice],
  templateUrl: "./film-strip.html",
  styleUrl: "./film-strip.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilmStripComponent {
  private readonly settingsService = inject(FilmStripSettingsService);
  private readonly filmStripService = inject(FilmStripService);
  private readonly exportService = inject(FilmStripExportService);

  // State
  protected readonly selectedIndex = signal<number | null>(null);
  protected readonly isFullscreen = signal(false);
  protected readonly selectedFormat = signal<"png" | "gif">("png");
  protected readonly isFormatDropdownOpen = signal(false);

  // Get settings state from service
  protected readonly useIntervalFiltering = this.settingsService.useIntervalFiltering;
  protected readonly minIntervalMs = this.settingsService.minIntervalMs;
  protected readonly showTimestamps = this.settingsService.exportShowTimestamps;

  // Range slider configuration
  protected readonly minInterval = 10; // 10ms minimum
  protected readonly maxInterval = 2000; // 2s maximum
  protected readonly intervalStep = 10; // 10ms steps

  // Computed properties
  protected readonly hasScreenshots = computed(
    () => this.filmStripService.screenshots().length > 0,
  );

  // FilmStripService applies the start, end and interval settings.
  protected readonly screenshotsWithMetadata = computed(() =>
    this.filmStripService.frames().map((frame) => ({ ...frame, dataUri: toDataUri(frame) })),
  );

  protected readonly selectedScreenshot = computed(() => {
    const index = this.selectedIndex();
    if (index === null) return null;
    return this.screenshotsWithMetadata()[index] || null;
  });

  /** How long the strip runs, from its start to its end. */
  protected readonly totalDuration = computed(() => {
    const range = this.filmStripService.range();
    return range ? formatTimestamp(range.end, range.start) : "0ms";
  });

  /** What `0 ms` stands for, when the strip does not start at the first screenshot. */
  protected readonly origin = computed(() => {
    const start = this.settingsService.start();
    const range = this.filmStripService.range();
    if (start.type === "first-screenshot" || !range || range.unresolved.includes("start")) {
      return null;
    }
    return describeAnchor(start);
  });

  /** Why the strip does not start or end where the settings say. */
  protected readonly rangeNotices = computed(() => {
    const unresolved = this.filmStripService.range()?.unresolved ?? [];
    const notices: string[] = [];
    if (unresolved.includes("start")) {
      notices.push(
        `This trace has no ${describeAnchor(this.settingsService.start())}, so the strip starts at the first screenshot.`,
      );
    }
    if (unresolved.includes("end")) {
      notices.push(
        `This trace has no ${describeAnchor(this.settingsService.end())} after the start, so the strip ends at the last screenshot.`,
      );
    }
    const reachEnd = this.filmStripService.intervalToReachEnd();
    if (reachEnd !== null) {
      notices.push(
        `The strip stops at ${MAX_SAMPLED_FRAMES} frames, before its end. An interval of ${reachEnd} ms or more reaches the end.`,
      );
    }
    return notices;
  });

  protected readonly displayedCount = computed(() => this.screenshotsWithMetadata().length);

  /** The markers to draw over the strip; empty when they are turned off. */
  protected readonly markers = computed(() =>
    this.settingsService.showMarkers() ? this.filmStripService.markers() : [],
  );

  /** Rows of marker labels above the frames. */
  protected readonly markerLanes = computed(() =>
    this.markers().reduce((lanes, marker) => Math.max(lanes, marker.lane + 1), 0),
  );

  /**
   * Where a marker sits across the track, in percent. The frames of one trace
   * share a size, so frame `i`'s centre is at (i + 0.5) / count.
   */
  protected markerLeft(marker: FilmStripMarker): number {
    return ((marker.position + 0.5) / this.displayedCount()) * 100;
  }

  protected readonly totalCount = computed(() => this.filmStripService.screenshots().length);

  protected readonly intervalLabel = computed(() => {
    const ms = this.minIntervalMs();
    if (ms >= 1000) {
      return `${(ms / 1000).toFixed(1)}s`;
    }
    return `${ms}ms`;
  });

  // Event handlers
  protected onSelectScreenshot(index: number): void {
    this.selectedIndex.set(index);
  }

  protected onClosePreview(): void {
    this.selectedIndex.set(null);
  }

  protected onToggleFullscreen(): void {
    this.isFullscreen.update((current) => !current);
  }

  protected onNavigatePrevious(): void {
    const current = this.selectedIndex();
    if (current !== null && current > 0) {
      this.selectedIndex.set(current - 1);
    }
  }

  protected onNavigateNext(): void {
    const current = this.selectedIndex();
    const max = this.screenshotsWithMetadata().length - 1;
    if (current !== null && current < max) {
      this.selectedIndex.set(current + 1);
    }
  }

  protected onOpenAdvancedSettings(): void {
    this.settingsService.open();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.selectedIndex() === null) return;

    switch (event.key) {
      case "Escape":
        this.onClosePreview();
        break;
      case "ArrowLeft":
        this.onNavigatePrevious();
        break;
      case "ArrowRight":
        this.onNavigateNext();
        break;
      case "f":
      case "F":
        this.onToggleFullscreen();
        break;
    }
  }

  protected trackByIndex(index: number): number {
    return index;
  }

  protected toggleFormatDropdown(): void {
    this.isFormatDropdownOpen.update((open) => !open);
  }

  protected closeFormatDropdown(): void {
    this.isFormatDropdownOpen.set(false);
  }

  protected selectFormat(format: "png" | "gif"): void {
    this.selectedFormat.set(format);
    this.closeFormatDropdown();
  }

  protected async onDownload(): Promise<void> {
    const frames = this.screenshotsWithMetadata();
    if (frames.length === 0) return;

    const format = this.selectedFormat();
    try {
      await this.exportService.download(format, frames, this.filmStripService.markers());
    } catch (error) {
      console.error(`Failed to download the film strip as ${format}:`, error);
      if (format === "gif") {
        alert("Failed to create GIF. Please try PNG format instead.");
      }
    }
  }
}
