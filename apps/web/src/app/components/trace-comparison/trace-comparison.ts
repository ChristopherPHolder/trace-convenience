import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import {
  describeAnchor,
  toDataUri,
  type EndAnchor,
  type PaintTheme,
  type StartAnchor,
} from "@trace-convenience/trace-core";
import {
  ComparisonExportService,
  type ComparisonExportFormat,
} from "../../services/comparison-export.service";
import {
  ComparisonService,
  MAX_COMPARED_TRACES,
  type ComparisonFileError,
} from "../../services/comparison.service";
import { PbBadge, PbButton, PbDescription, PbIconButton, PbNotice } from "../../design-system";
import { AnchorPickerComponent } from "../anchor-picker/anchor-picker";

/** Interval choices, in ms. A comparison always samples at an interval. */
const INTERVALS_MS = [50, 100, 200, 250, 500, 1000, 2000, 5000];

/**
 * Two to four traces as rows on one clock. Each row starts at its own start
 * event and ends at its own end, so the faster one is visibly shorter.
 */
@Component({
  selector: "app-trace-comparison",
  imports: [AnchorPickerComponent, PbBadge, PbButton, PbDescription, PbIconButton, PbNotice],
  templateUrl: "./trace-comparison.html",
  styleUrl: "./trace-comparison.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TraceComparisonComponent {
  private readonly comparison = inject(ComparisonService);
  private readonly exportService = inject(ComparisonExportService);

  protected readonly intervals = INTERVALS_MS;
  protected readonly maxTraces = MAX_COMPARED_TRACES;
  protected readonly traces = this.comparison.traces;
  protected readonly isFull = this.comparison.isFull;
  protected readonly intervalMs = this.comparison.intervalMs;
  protected readonly start = this.comparison.start;
  protected readonly end = this.comparison.end;
  protected readonly title = this.comparison.title;
  protected readonly theme = this.comparison.theme;
  protected readonly startAnchors = this.comparison.startAnchors;
  protected readonly endAnchors = this.comparison.endAnchors;

  protected readonly errors = signal<ComparisonFileError[]>([]);
  protected readonly isAdding = signal(false);
  protected readonly format = signal<ComparisonExportFormat>("png");
  protected readonly exportError = signal<string | null>(null);

  protected readonly layout = this.comparison.layout;

  /** Each row of the layout with its trace's id, file and frames ready for `<img>`. */
  protected readonly rows = computed(() => {
    const traces = this.traces();
    return this.layout().rows.map((row, index) => ({
      ...row,
      id: traces[index].id,
      fileName: traces[index].fileName,
      images: row.frames.map((frame) => toDataUri(frame)),
      notices: this.noticesFor(row.range?.unresolved ?? []),
    }));
  });

  /** Set when the rows were too long for the chosen interval and it was raised. */
  protected readonly raisedInterval = computed(() => {
    const layout = this.layout();
    return layout.intervalMs !== layout.requestedIntervalMs ? layout.intervalMs : null;
  });

  protected readonly missing = computed(() => Math.max(0, 2 - this.traces().length));

  constructor() {
    this.comparison.includeLoadedTrace();
  }

  protected async onAddFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;
    this.isAdding.set(true);
    this.errors.set(await this.comparison.addFiles(files));
    this.isAdding.set(false);
  }

  protected onLabelChange(id: string, event: Event): void {
    this.comparison.setLabel(id, (event.target as HTMLInputElement).value);
  }

  protected onRemove(id: string): void {
    this.comparison.remove(id);
  }

  protected onMove(id: string, by: -1 | 1): void {
    this.comparison.move(id, by);
  }

  protected onStartChange(anchor: StartAnchor | EndAnchor): void {
    this.comparison.setStart(anchor as StartAnchor);
  }

  protected onEndChange(anchor: StartAnchor | EndAnchor): void {
    this.comparison.setEnd(anchor as EndAnchor);
  }

  protected onIntervalChange(event: Event): void {
    this.comparison.setIntervalMs(Number((event.target as HTMLSelectElement).value));
  }

  protected onTitleChange(event: Event): void {
    this.comparison.setTitle((event.target as HTMLInputElement).value);
  }

  protected onThemeChange(event: Event): void {
    this.comparison.setTheme((event.target as HTMLSelectElement).value as PaintTheme);
  }

  protected onFormatChange(event: Event): void {
    this.format.set((event.target as HTMLSelectElement).value as ComparisonExportFormat);
  }

  protected async onDownload(): Promise<void> {
    this.exportError.set(null);
    try {
      await this.exportService.download(this.format());
    } catch (error) {
      this.exportError.set(
        `The export failed. ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private noticesFor(unresolved: readonly ("start" | "end")[]): string[] {
    const notices: string[] = [];
    if (unresolved.includes("start")) {
      notices.push(`No ${describeAnchor(this.start())}: starts at the first screenshot.`);
    }
    if (unresolved.includes("end")) {
      notices.push(
        `No ${describeAnchor(this.end())} after the start: ends at the last screenshot.`,
      );
    }
    return notices;
  }
}
