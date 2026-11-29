import { Component, ChangeDetectionStrategy, inject, computed, signal } from "@angular/core";
import {
  describeMarkerSource,
  formatAnchor,
  markerEndAnchor,
  type EndAnchor,
  type MarkerDefinition,
  type MarkerSource,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import { FilmStripSettingsService } from "../../services/film-strip-settings.service";
import { FilmStripService } from "../../services/film-strip.service";
import {
  PbButton,
  PbDescription,
  PbEyebrow,
  PbHeading,
  PbIconButton,
  PbSwitch,
} from "../../design-system";

interface Choice<T extends string> {
  value: T;
  label: string;
}

const START_LABELS: Record<StartAnchor["type"], string> = {
  "first-screenshot": "First screenshot",
  "navigation-start": "Navigation start",
  "soft-navigation-start": "Soft navigation start",
  "first-input": "First click or tap",
  mark: "User timing mark",
  time: "A time after the first screenshot",
};

const END_LABELS: Record<EndAnchor["type"], string> = {
  "last-screenshot": "Last screenshot",
  time: "A time after the start",
  mark: "User timing mark",
  fcp: "First contentful paint",
  lcp: "Last LCP candidate",
  "last-layout-shift": "Last layout shift",
};

const MARKER_LABELS: Record<MarkerSource["type"], string> = {
  mark: "User timing mark",
  fcp: "First contentful paint (FCP)",
  lcp: "Last LCP candidate",
  "layout-shifts": "Layout shifts",
  time: "A time after the start",
};

/** Layout shifts below this score are hard to see, so a new shift marker starts here. */
const DEFAULT_MIN_SHIFT_SCORE = 0.01;

/**
 * The anchor types to offer: the ones the trace has, a time, and the current
 * choice even when this trace does not have it, so the select never lies.
 */
function choices<T extends string>(
  available: readonly { type: T }[],
  always: T,
  current: T,
  labels: Record<T, string>,
): Choice<T>[] {
  const types = new Set<T>(available.map((anchor) => anchor.type));
  types.add(always);
  types.add(current);
  return (Object.keys(labels) as T[])
    .filter((type) => types.has(type))
    .map((type) => ({ value: type, label: labels[type] }));
}

function withCurrent(names: string[], current: string | null): string[] {
  return current === null || current === "" || names.includes(current)
    ? names
    : [current, ...names];
}

@Component({
  selector: "app-film-strip-settings-dialog",
  imports: [PbButton, PbDescription, PbEyebrow, PbHeading, PbIconButton, PbSwitch],
  templateUrl: "./film-strip-settings-dialog.html",
  styleUrl: "./film-strip-settings-dialog.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FilmStripSettingsDialogComponent {
  private readonly settingsService = inject(FilmStripSettingsService);
  private readonly filmStripService = inject(FilmStripService);

  // Expose service signals
  protected readonly isOpen = this.settingsService.isOpen;
  protected readonly exportShowTimestamps = this.settingsService.exportShowTimestamps;
  protected readonly useIntervalFiltering = this.settingsService.useIntervalFiltering;
  protected readonly minIntervalMs = this.settingsService.minIntervalMs;
  protected readonly start = this.settingsService.start;
  protected readonly end = this.settingsService.end;
  protected readonly maxStartMs = computed(() =>
    Math.floor(this.filmStripService.totalDurationMs()),
  );

  protected readonly startMark = computed(() => {
    const start = this.start();
    return start.type === "mark" ? start.name : null;
  });
  protected readonly startTimeMs = computed(() => {
    const start = this.start();
    return start.type === "time" ? start.ms : 0;
  });
  protected readonly endMark = computed(() => {
    const end = this.end();
    return end.type === "mark" ? end.name : null;
  });
  protected readonly endTimeMs = computed(() => {
    const end = this.end();
    return end.type === "time" ? end.ms : 0;
  });

  /** The names of the trace's user timing marks. */
  protected readonly markNames = computed(() =>
    this.filmStripService
      .startAnchors()
      .flatMap((anchor) => (anchor.type === "mark" ? [anchor.name] : [])),
  );

  /** The marks to offer for the start, with the current one even when this trace lacks it. */
  protected readonly startMarkChoices = computed(() =>
    withCurrent(this.markNames(), this.startMark()),
  );
  protected readonly endMarkChoices = computed(() => withCurrent(this.markNames(), this.endMark()));

  protected readonly startChoices = computed(() =>
    choices(this.filmStripService.startAnchors(), "time", this.start().type, START_LABELS),
  );

  protected readonly markers = this.settingsService.markers;
  protected readonly showMarkers = this.settingsService.showMarkers;

  protected readonly markerChoices = computed(() =>
    choices(this.filmStripService.markerSources(), "time", "time", MARKER_LABELS),
  );

  // The marker being added.
  private readonly chosenMarkerType = signal<MarkerSource["type"] | null>(null);
  protected readonly newMarkerType = computed(() => {
    const chosen = this.chosenMarkerType();
    const available = this.markerChoices();
    return available.some((choice) => choice.value === chosen) ? chosen! : available[0].value;
  });
  private readonly chosenMarkerMark = signal<string | null>(null);
  protected readonly newMarkerMark = computed(() => {
    const chosen = this.chosenMarkerMark();
    return chosen !== null && this.markNames().includes(chosen) ? chosen : this.markNames()[0];
  });
  protected readonly newMarkerMinScore = signal(DEFAULT_MIN_SHIFT_SCORE);
  protected readonly newMarkerMs = signal(1000);
  protected readonly newMarkerLabel = signal("");

  /** The end anchor the strip has now, as text, to tell which marker it ends on. */
  private readonly endText = computed(() => formatAnchor(this.end()));

  protected describeMarker(marker: MarkerDefinition): string {
    const source = describeMarkerSource(marker.source);
    return marker.label ? `${marker.label} (${source})` : source;
  }

  protected endsOn(marker: MarkerDefinition): boolean {
    return formatAnchor(markerEndAnchor(marker.source)) === this.endText();
  }

  protected readonly endChoices = computed(() =>
    choices(this.filmStripService.endAnchors(), "time", this.end().type, END_LABELS),
  );

  // Range slider configuration
  protected readonly minInterval = 10; // 10ms minimum
  protected readonly maxInterval = 2000; // 2s maximum
  protected readonly intervalStep = 10; // 10ms steps

  // Computed interval label
  protected readonly intervalLabel = computed(() => {
    const ms = this.minIntervalMs();
    if (ms >= 1000) {
      return `${(ms / 1000).toFixed(1)}s`;
    }
    return `${ms}ms`;
  });

  // Event handlers
  protected onClose(): void {
    this.settingsService.close();
  }

  protected onExportShowTimestampsToggle(): void {
    this.settingsService.setExportShowTimestamps(!this.exportShowTimestamps());
  }

  protected onToggleFiltering(): void {
    this.settingsService.setUseIntervalFiltering(!this.useIntervalFiltering());
  }

  protected onIntervalChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    const value = parseInt(target.value, 10);
    this.settingsService.setMinIntervalMs(value);
  }

  protected onStartTypeChange(event: Event): void {
    const type = (event.target as HTMLSelectElement).value as StartAnchor["type"];
    const current = this.start();
    switch (type) {
      case "mark":
        this.settingsService.setStart({
          type,
          name: current.type === "mark" ? current.name : (this.markNames()[0] ?? ""),
        });
        break;
      case "time":
        this.settingsService.setStart({ type, ms: current.type === "time" ? current.ms : 0 });
        break;
      default:
        this.settingsService.setStart({ type });
    }
  }

  protected onStartMarkChange(event: Event): void {
    this.settingsService.setStart({
      type: "mark",
      name: (event.target as HTMLSelectElement).value,
    });
  }

  protected onStartTimeChange(event: Event): void {
    const value = parseInt((event.target as HTMLInputElement).value, 10);
    if (!isNaN(value) && value >= 0) {
      this.settingsService.setStart({ type: "time", ms: value });
    }
  }

  protected onToggleShowMarkers(): void {
    this.settingsService.setShowMarkers(!this.showMarkers());
  }

  protected onNewMarkerTypeChange(event: Event): void {
    this.chosenMarkerType.set((event.target as HTMLSelectElement).value as MarkerSource["type"]);
  }

  protected onNewMarkerMarkChange(event: Event): void {
    this.chosenMarkerMark.set((event.target as HTMLSelectElement).value);
  }

  protected onNewMarkerMinScoreChange(event: Event): void {
    const value = parseFloat((event.target as HTMLInputElement).value);
    if (!isNaN(value) && value >= 0) this.newMarkerMinScore.set(value);
  }

  protected onNewMarkerMsChange(event: Event): void {
    const value = parseInt((event.target as HTMLInputElement).value, 10);
    if (!isNaN(value) && value >= 0) this.newMarkerMs.set(value);
  }

  protected onNewMarkerLabelChange(event: Event): void {
    this.newMarkerLabel.set((event.target as HTMLInputElement).value);
  }

  protected onAddMarker(): void {
    let source: MarkerSource;
    switch (this.newMarkerType()) {
      case "mark":
        source = { type: "mark", name: this.newMarkerMark() ?? "" };
        break;
      case "fcp":
        source = { type: "fcp" };
        break;
      case "lcp":
        source = { type: "lcp" };
        break;
      case "layout-shifts":
        source = { type: "layout-shifts", minScore: this.newMarkerMinScore() };
        break;
      case "time":
        source = { type: "time", ms: this.newMarkerMs() };
        break;
    }
    const label = this.newMarkerLabel().trim();
    this.settingsService.addMarker(label ? { source, label } : { source });
    this.newMarkerLabel.set("");
  }

  protected onRemoveMarker(index: number): void {
    this.settingsService.removeMarker(index);
  }

  /** Ends the strip on a marker: the last frame is the first one at or after it. */
  protected onEndOnMarker(marker: MarkerDefinition): void {
    this.settingsService.setEnd(markerEndAnchor(marker.source));
  }

  protected onEndTypeChange(event: Event): void {
    const type = (event.target as HTMLSelectElement).value as EndAnchor["type"];
    const current = this.end();
    switch (type) {
      case "mark":
        this.settingsService.setEnd({
          type,
          name: current.type === "mark" ? current.name : (this.markNames()[0] ?? ""),
        });
        break;
      case "time": {
        // Start from the strip's current length, so the strip does not jump.
        const range = this.filmStripService.range();
        const ms = range ? Math.max(1, Math.round((range.end - range.start) / 1000)) : 1000;
        this.settingsService.setEnd({ type, ms: current.type === "time" ? current.ms : ms });
        break;
      }
      default:
        this.settingsService.setEnd({ type });
    }
  }

  protected onEndMarkChange(event: Event): void {
    this.settingsService.setEnd({ type: "mark", name: (event.target as HTMLSelectElement).value });
  }

  protected onEndTimeChange(event: Event): void {
    const value = parseInt((event.target as HTMLInputElement).value, 10);
    if (!isNaN(value) && value > 0) {
      this.settingsService.setEnd({ type: "time", ms: value });
    }
  }
}
