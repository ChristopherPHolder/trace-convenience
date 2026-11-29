/** A `performance.mark()` the page set. */
export interface UserTimingMark {
  name: string;
  /** Trace timestamp in microseconds. */
  timestamp: number;
}

export interface LayoutShift {
  /** Trace timestamp in microseconds. */
  timestamp: number;
  /** The shift's contribution to CLS. */
  score: number;
  /** Shifts within 500 ms of an input do not count towards CLS. */
  hadRecentInput: boolean;
}

/**
 * Moments in a trace that a film strip can start or end at. Timestamps are in
 * microseconds, as in the trace. Lists are sorted by time.
 */
export interface TraceMoments {
  /** The first navigation of the page's main frame, or `null`. */
  navigationStart: number | null;
  /** Each soft navigation: a single-page app changing the URL without a page load. */
  softNavigationStarts: number[];
  /** The first click, tap or key press, or `null`. */
  firstInput: number | null;
  /** The page's user timing marks, without the browser's navigation timing marks. */
  marks: UserTimingMark[];
  /** The main frame's first contentful paint, or `null`. */
  firstContentfulPaint: number | null;
  /** Each largest contentful paint candidate of the main frame. The last one is the LCP. */
  lcpCandidates: number[];
  /** Each layout shift of the main frame. */
  layoutShifts: LayoutShift[];
}

export const NO_MOMENTS: TraceMoments = {
  navigationStart: null,
  softNavigationStarts: [],
  firstInput: null,
  marks: [],
  firstContentfulPaint: null,
  lcpCandidates: [],
  layoutShifts: [],
};

/** The fields of a trace event the moments are read from. */
export interface MomentEvent {
  name?: string;
  cat?: string;
  ph?: string;
  ts?: number;
  args?: {
    frame?: string;
    data?: unknown;
  };
}

/**
 * Names Chrome writes to `blink.user_timing` for the navigation timing API.
 * They are not marks the page set, so DevTools leaves them out of its timings
 * track too. `mark_feature_usage` is how frameworks report the features they use.
 */
const BROWSER_MARK_NAMES = new Set([
  "navigationStart",
  "unloadEventStart",
  "unloadEventEnd",
  "redirectStart",
  "redirectEnd",
  "fetchStart",
  "commitNavigationEnd",
  "domainLookupStart",
  "domainLookupEnd",
  "connectStart",
  "connectEnd",
  "secureConnectionStart",
  "requestStart",
  "responseStart",
  "responseEnd",
  "domLoading",
  "domInteractive",
  "domContentLoadedEventStart",
  "domContentLoadedEventEnd",
  "domComplete",
  "loadEventStart",
  "loadEventEnd",
  "mark_feature_usage",
]);

/** The DOM events that mean the user clicked, tapped or typed. */
const INPUT_EVENT_TYPES = new Set([
  "pointerdown",
  "pointerup",
  "mousedown",
  "mouseup",
  "click",
  "touchstart",
  "touchend",
  "keydown",
  "keypress",
  "keyup",
]);

interface PendingMark {
  name: string;
  ts: number;
  startTimeMs?: number;
  navigationId?: string;
}

interface FrameEvent {
  ts: number;
  frame?: string;
  /** What the event says about its frame: true, false, or nothing. */
  isMainFrame?: boolean;
}

/**
 * Collects the moments of a trace while `parseTrace` walks its events, so the
 * trace is read only once.
 */
export class MomentCollector {
  private readonly navigationStarts: FrameEvent[] = [];
  private readonly navigationStartById = new Map<string, number>();
  private readonly softNavigationStarts: number[] = [];
  private firstInput: number | null = null;
  private readonly marks: PendingMark[] = [];
  private readonly contentfulPaints: FrameEvent[] = [];
  private readonly lcpCandidates: FrameEvent[] = [];
  private readonly layoutShifts: (FrameEvent & { score: number; hadRecentInput: boolean })[] = [];

  add(event: MomentEvent): void {
    const { name, ts } = event;
    if (typeof name !== "string" || typeof ts !== "number") return;
    const rawData = event.args?.data;
    const data: Record<string, unknown> =
      rawData && typeof rawData === "object" ? (rawData as Record<string, unknown>) : {};

    switch (name) {
      case "navigationStart":
        this.addNavigationStart(event, ts, data);
        return;
      case "SoftNavigationStart":
        this.softNavigationStarts.push(ts);
        return;
      case "firstContentfulPaint":
        this.contentfulPaints.push(frameEvent(event, ts, data));
        return;
      case "largestContentfulPaint::Candidate":
        this.lcpCandidates.push(frameEvent(event, ts, data));
        return;
      case "LayoutShift":
        this.layoutShifts.push({
          ...frameEvent(event, ts, data),
          score: numberOr(data["weighted_score_delta"], numberOr(data["score"], 0)),
          hadRecentInput: data["had_recent_input"] === true,
        });
        return;
      case "EventDispatch":
      case "EventTiming":
        // EventTiming is an async pair; its begin event is when the input happened.
        if (name === "EventTiming" && event.ph !== "b") return;
        if (typeof data["type"] === "string" && INPUT_EVENT_TYPES.has(data["type"])) {
          this.firstInput = this.firstInput === null ? ts : Math.min(this.firstInput, ts);
        }
        return;
    }

    if (isUserTimingMark(event) && !BROWSER_MARK_NAMES.has(name)) {
      this.marks.push({
        name,
        ts,
        startTimeMs: typeof data["callTime"] === "number" ? undefined : startTimeOf(data),
        navigationId: stringOrUndefined(data["navigationId"]),
      });
    }
  }

  finish(): TraceMoments {
    const mainNavigations = this.navigationStarts.filter((nav) => nav.isMainFrame !== false);
    const mainFrames = new Set(mainNavigations.map((nav) => nav.frame).filter(isDefined));
    const inMainFrame = (event: FrameEvent) =>
      event.isMainFrame ?? (mainFrames.size === 0 || !event.frame || mainFrames.has(event.frame));

    return {
      navigationStart:
        mainNavigations.length > 0 ? min(mainNavigations.map((nav) => nav.ts)) : null,
      softNavigationStarts: sorted(this.softNavigationStarts),
      firstInput: this.firstInput,
      marks: this.marks
        .map((mark) => ({ name: mark.name, timestamp: this.markTimestamp(mark) }))
        .sort((a, b) => a.timestamp - b.timestamp),
      firstContentfulPaint:
        sorted(this.contentfulPaints.filter(inMainFrame).map((fcp) => fcp.ts))[0] ?? null,
      lcpCandidates: sorted(this.lcpCandidates.filter(inMainFrame).map((lcp) => lcp.ts)),
      layoutShifts: this.layoutShifts
        .filter(inMainFrame)
        .map(({ ts, score, hadRecentInput }) => ({ timestamp: ts, score, hadRecentInput }))
        .sort((a, b) => a.timestamp - b.timestamp),
    };
  }

  private addNavigationStart(event: MomentEvent, ts: number, data: Record<string, unknown>): void {
    const navigationId = stringOrUndefined(data["navigationId"]);
    if (navigationId) this.navigationStartById.set(navigationId, ts);

    // The initial empty document of a frame also starts a navigation, without a URL.
    const url = data["documentLoaderURL"];
    if (typeof url === "string" && (url === "" || url.startsWith("about:"))) return;

    const outermost = data["isOutermostMainFrame"];
    const loadingMain = data["isLoadingMainFrame"];
    this.navigationStarts.push({
      ts,
      frame: event.args?.frame,
      isMainFrame:
        typeof outermost === "boolean"
          ? outermost
          : typeof loadingMain === "boolean"
            ? loadingMain
            : undefined,
    });
  }

  /**
   * Chrome writes a mark at its start time, and keeps when `mark()` was called
   * in `callTime`. Older versions wrote the call time and kept a custom start
   * time in `startTime`, in ms from the navigation start.
   */
  private markTimestamp(mark: PendingMark): number {
    if (mark.startTimeMs === undefined || !mark.navigationId) return mark.ts;
    const navigationStart = this.navigationStartById.get(mark.navigationId);
    return navigationStart === undefined ? mark.ts : navigationStart + mark.startTimeMs * 1000;
  }
}

function isUserTimingMark(event: MomentEvent): boolean {
  // `b` and `e` are the halves of a `performance.measure()`.
  return (
    (event.ph === "R" || event.ph === "I" || event.ph === "n") &&
    (event.cat ?? "").split(",").includes("blink.user_timing")
  );
}

function frameEvent(event: MomentEvent, ts: number, data: Record<string, unknown>): FrameEvent {
  const flag = data["isOutermostMainFrame"] ?? data["isMainFrame"] ?? data["is_main_frame"];
  return {
    ts,
    frame: event.args?.frame,
    isMainFrame: typeof flag === "boolean" ? flag : undefined,
  };
}

function startTimeOf(data: Record<string, unknown>): number | undefined {
  const value = data["startTime"];
  return typeof value === "number" ? value : undefined;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

function min(values: number[]): number {
  return values.reduce((a, b) => Math.min(a, b));
}

function sorted(values: number[]): number[] {
  return [...values].sort((a, b) => a - b);
}
