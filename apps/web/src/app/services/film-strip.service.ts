import { Injectable, computed, inject } from "@angular/core";
import {
  NO_MOMENTS,
  endAnchorsIn,
  layoutFilmStripMarkers,
  markerSourcesIn,
  resolveFilmStripRange,
  screenshotSpanMs,
  selectFilmStripFrames,
  startAnchorsIn,
} from "@trace-convenience/trace-core";
import { FilmStripSettingsService } from "./film-strip-settings.service";
import { TraceService } from "./trace.service";

/**
 * The film strip of the loaded trace: where it starts and ends, and which
 * frames the current settings select. The strip component and the WebMCP tools
 * both read it, so they always agree.
 */
@Injectable({
  providedIn: "root",
})
export class FilmStripService {
  private readonly traceService = inject(TraceService);
  private readonly settingsService = inject(FilmStripSettingsService);

  private readonly trace = computed(() => {
    const parsed = this.traceService.currentParsedTrace();
    return { screenshots: parsed?.screenshots ?? [], moments: parsed?.moments ?? NO_MOMENTS };
  });

  /** Every screenshot of the loaded trace. Empty when no trace is loaded. */
  readonly screenshots = computed(() => this.trace().screenshots);

  /** Time between the first and last screenshot, in ms. */
  readonly totalDurationMs = computed(() => screenshotSpanMs(this.screenshots()));

  /** The start anchors the loaded trace has. Times are left out. */
  readonly startAnchors = computed(() => startAnchorsIn(this.trace()));

  /** The end anchors the loaded trace has. Times are left out. */
  readonly endAnchors = computed(() => endAnchorsIn(this.trace()));

  /** The marker sources the loaded trace has. Times are left out. */
  readonly markerSources = computed(() => markerSourcesIn(this.trace()));

  /** Where the strip starts and ends. `null` without screenshots. */
  readonly range = computed(() =>
    resolveFilmStripRange(this.trace(), {
      start: this.settingsService.start(),
      end: this.settingsService.end(),
    }),
  );

  /** The frames the current settings select from the loaded trace. */
  readonly frames = computed(() => {
    const settings = this.settingsService;
    return selectFilmStripFrames(this.screenshots(), {
      window: this.range() ?? undefined,
      intervalMs: settings.useIntervalFiltering() ? settings.minIntervalMs() : undefined,
    });
  });

  /** The markers placed between the frames, whether or not they are shown. */
  readonly markers = computed(() => {
    const range = this.range();
    if (!range) return [];
    return layoutFilmStripMarkers(
      this.trace(),
      this.settingsService.markers(),
      this.frames(),
      range,
    );
  });
}
