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
import { AnchorPickerComponent } from "../anchor-picker/anchor-picker";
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

const MARKER_LABELS: Record<MarkerSource["type"], string> = {
  mark: "User timing mark",
  fcp: "First contentful paint (FCP)",
  lcp: "Last LCP candidate",
  "layout-shifts": "Layout shifts",
  time: "A time after the start",
};

/** Layout shifts below this score are hard to see, so a new shift marker starts here. */
const DEFAULT_MIN_SHIFT_SCORE = 0.01;

/** The marker sources to offer: the ones the trace has, and a time. */
function markerChoices(available: readonly MarkerSource[]): Choice<MarkerSource["type"]>[] {
  const types = new Set(available.map((source) => source.type));
  types.add("time");
  return (Object.keys(MARKER_LABELS) as MarkerSource["type"][])
    .filter((type) => types.has(type))
    .map((type) => ({ value: type, label: MARKER_LABELS[type] }));
}

@Component({
  selector: "app-film-strip-settings-dialog",
  imports: [
    AnchorPickerComponent,
    PbButton,
    PbDescription,
    PbEyebrow,
    PbHeading,
    PbIconButton,
    PbSwitch,
  ],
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

  protected readonly startAnchors = this.filmStripService.startAnchors;
  protected readonly endAnchors = this.filmStripService.endAnchors;

  /** The strip's length now, in ms: where an end time starts, so the strip does not jump. */
  protected readonly stripLengthMs = computed(() => {
    const range = this.filmStripService.range();
    return range ? Math.max(1, Math.round((range.end - range.start) / 1000)) : 1000;
  });

  /** The names of the trace's user timing marks. */
  protected readonly markNames = computed(() =>
    this.startAnchors().flatMap((anchor) => (anchor.type === "mark" ? [anchor.name] : [])),
  );

  protected readonly markers = this.settingsService.markers;
  protected readonly showMarkers = this.settingsService.showMarkers;

  protected readonly markerChoices = computed(() =>
    markerChoices(this.filmStripService.markerSources()),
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

  protected onStartChange(anchor: StartAnchor | EndAnchor): void {
    this.settingsService.setStart(anchor as StartAnchor);
  }

  protected onEndChange(anchor: StartAnchor | EndAnchor): void {
    this.settingsService.setEnd(anchor as EndAnchor);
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
}
