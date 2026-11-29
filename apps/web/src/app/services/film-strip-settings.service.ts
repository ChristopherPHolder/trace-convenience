import { Injectable, signal } from "@angular/core";
import {
  FIRST_SCREENSHOT,
  LAST_SCREENSHOT,
  type EndAnchor,
  type MarkerDefinition,
  type StartAnchor,
} from "@trace-convenience/trace-core";

export interface FilmStripSettings {
  exportImageHeight: number;
  exportPadding: number;
  exportShowTimestamps: boolean;
  useIntervalFiltering: boolean;
  minIntervalMs: number;
  start: StartAnchor;
  end: EndAnchor;
  markers: MarkerDefinition[];
  showMarkers: boolean;
}

@Injectable({
  providedIn: "root",
})
export class FilmStripSettingsService {
  // Settings state
  private readonly _exportImageHeight = signal<number>(200);
  private readonly _exportPadding = signal<number>(10);
  private readonly _exportShowTimestamps = signal<boolean>(true);
  private readonly _useIntervalFiltering = signal<boolean>(true);
  private readonly _minIntervalMs = signal<number>(100);
  private readonly _start = signal<StartAnchor>(FIRST_SCREENSHOT);
  private readonly _end = signal<EndAnchor>(LAST_SCREENSHOT);
  private readonly _markers = signal<MarkerDefinition[]>([]);
  private readonly _showMarkers = signal<boolean>(true);
  private readonly _isOpen = signal<boolean>(false);

  // Public readonly signals
  readonly exportImageHeight = this._exportImageHeight.asReadonly();
  readonly exportPadding = this._exportPadding.asReadonly();
  readonly exportShowTimestamps = this._exportShowTimestamps.asReadonly();
  readonly useIntervalFiltering = this._useIntervalFiltering.asReadonly();
  readonly minIntervalMs = this._minIntervalMs.asReadonly();
  /** What the strip starts at. Frame times count from it. */
  readonly start = this._start.asReadonly();
  /** What the strip ends at. */
  readonly end = this._end.asReadonly();
  /** The moments to mark on the strip. */
  readonly markers = this._markers.asReadonly();
  /** Whether the markers show, on the page and in exports. */
  readonly showMarkers = this._showMarkers.asReadonly();
  readonly isOpen = this._isOpen.asReadonly();

  // Methods to update settings
  setExportImageHeight(value: number): void {
    this._exportImageHeight.set(value);
  }

  setExportPadding(value: number): void {
    this._exportPadding.set(value);
  }

  setExportShowTimestamps(value: boolean): void {
    this._exportShowTimestamps.set(value);
  }

  setUseIntervalFiltering(value: boolean): void {
    this._useIntervalFiltering.set(value);
  }

  setMinIntervalMs(value: number): void {
    this._minIntervalMs.set(value);
  }

  setStart(value: StartAnchor): void {
    this._start.set(value);
  }

  setEnd(value: EndAnchor): void {
    this._end.set(value);
  }

  setMarkers(value: MarkerDefinition[]): void {
    this._markers.set(value);
  }

  addMarker(value: MarkerDefinition): void {
    this._markers.update((markers) => [...markers, value]);
  }

  removeMarker(index: number): void {
    this._markers.update((markers) => markers.filter((_, i) => i !== index));
  }

  setShowMarkers(value: boolean): void {
    this._showMarkers.set(value);
  }

  // Methods to control dialog visibility
  open(): void {
    this._isOpen.set(true);
  }

  close(): void {
    this._isOpen.set(false);
  }

  toggle(): void {
    this._isOpen.update((current) => !current);
  }

  // Get all settings at once
  getSettings(): FilmStripSettings {
    return {
      exportImageHeight: this._exportImageHeight(),
      exportPadding: this._exportPadding(),
      exportShowTimestamps: this._exportShowTimestamps(),
      useIntervalFiltering: this._useIntervalFiltering(),
      minIntervalMs: this._minIntervalMs(),
      start: this._start(),
      end: this._end(),
      markers: this._markers(),
      showMarkers: this._showMarkers(),
    };
  }
}
