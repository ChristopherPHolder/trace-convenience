import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";
import type { EndAnchor, StartAnchor } from "@trace-convenience/trace-core";

type Anchor = StartAnchor | EndAnchor;
type AnchorType = Anchor["type"];

const LABELS: Record<"start" | "end", Partial<Record<AnchorType, string>>> = {
  start: {
    "first-screenshot": "First screenshot",
    "navigation-start": "Navigation start",
    "soft-navigation-start": "Soft navigation start",
    "first-input": "First click or tap",
    mark: "User timing mark",
    time: "A time after the first screenshot",
  },
  end: {
    "last-screenshot": "Last screenshot",
    time: "A time after the start",
    mark: "User timing mark",
    fcp: "First contentful paint",
    lcp: "Last LCP candidate",
    "last-layout-shift": "Last layout shift",
  },
};

/**
 * Picks what a strip starts or ends at: the events a trace has, a user timing
 * mark by name, or a time. The current choice stays listed even when the
 * trace does not have it, so the select never shows something else.
 */
@Component({
  selector: "app-anchor-picker",
  templateUrl: "./anchor-picker.html",
  styleUrl: "./anchor-picker.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnchorPickerComponent {
  /** Which end of the strip this picks. */
  readonly kind = input.required<"start" | "end">();
  /** Prefix of the controls' ids, so their labels point at them. */
  readonly idPrefix = input.required<string>();
  readonly anchor = input.required<Anchor>();
  /** The anchors the trace has, one per mark name. */
  readonly available = input.required<readonly Anchor[]>();
  /** The time to start from when "a time" is chosen. */
  readonly defaultTimeMs = input(0);
  readonly maxTimeMs = input<number | null>(null);

  readonly anchorChange = output<Anchor>();

  protected readonly label = computed(() => (this.kind() === "start" ? "Start at" : "End at"));
  protected readonly timeLabel = computed(() =>
    this.kind() === "start" ? "Time after the first screenshot (ms)" : "Time after the start (ms)",
  );
  protected readonly minTimeMs = computed(() => (this.kind() === "start" ? 0 : 1));

  protected readonly choices = computed(() => {
    const labels = LABELS[this.kind()];
    const types = new Set<AnchorType>(this.available().map((anchor) => anchor.type));
    types.add("time");
    types.add(this.anchor().type);
    return (Object.keys(labels) as AnchorType[])
      .filter((type) => types.has(type))
      .map((type) => ({ value: type, label: labels[type] ?? type }));
  });

  protected readonly markName = computed(() => {
    const anchor = this.anchor();
    return anchor.type === "mark" ? anchor.name : null;
  });

  protected readonly timeMs = computed(() => {
    const anchor = this.anchor();
    return anchor.type === "time" ? anchor.ms : 0;
  });

  /** The marks to offer, with the current one even when this trace lacks it. */
  protected readonly markNames = computed(() => {
    const names = this.available().flatMap((anchor) =>
      anchor.type === "mark" ? [anchor.name] : [],
    );
    const current = this.markName();
    return current && !names.includes(current) ? [current, ...names] : names;
  });

  protected onTypeChange(event: Event): void {
    const type = (event.target as HTMLSelectElement).value as AnchorType;
    const current = this.anchor();
    switch (type) {
      case "mark":
        this.anchorChange.emit({
          type,
          name: current.type === "mark" ? current.name : (this.markNames()[0] ?? ""),
        });
        break;
      case "time":
        this.anchorChange.emit({
          type,
          ms: current.type === "time" ? current.ms : this.defaultTimeMs(),
        });
        break;
      default:
        this.anchorChange.emit({ type } as Anchor);
    }
  }

  protected onMarkChange(event: Event): void {
    this.anchorChange.emit({ type: "mark", name: (event.target as HTMLSelectElement).value });
  }

  protected onTimeChange(event: Event): void {
    const value = parseInt((event.target as HTMLInputElement).value, 10);
    if (!isNaN(value) && value >= this.minTimeMs()) {
      this.anchorChange.emit({ type: "time", ms: value });
    }
  }
}
