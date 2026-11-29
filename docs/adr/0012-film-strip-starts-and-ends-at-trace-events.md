# 0012. Film strip starts and ends at trace events

- Status: Accepted
- Date: 2026-11-29

## Context

The strip's clock started at the first screenshot, and its only window was a start and end time in milliseconds from there. The moment a reader cares about is usually something else: the navigation start, the tap that began a soft navigation, or a mark the page sets when its content is in place. Finding those offsets meant reading the trace events by hand, and the frame labels still counted from the window start, not from the event.

A CLI and a comparison view are planned on top of the same logic, so the choice of start and end has to be data that any front end can pass around, not UI state.

## Decision

- **Anchors, not offsets.** A strip has a start anchor (first screenshot, navigation start, soft navigation start, first click or tap, a user timing mark, or a time after the first screenshot) and an end anchor (last screenshot, a time after the start, a mark, the last LCP candidate, or the last layout shift). They replace the time range filter. A time is still an anchor, so nothing the old filter could do is lost.
- **The start is the origin.** `0 ms` is the start event, on the page, in the exports and in the WebMCP tools' frame times.
- **`parseTrace` collects the moments in the same pass** as the screenshots, into `ParsedTrace.moments`. A trace can be tens of megabytes; reading it twice would double the cost. Only the main frame's navigation, LCP and layout shifts count. User timing marks leave out the navigation timing names and `mark_feature_usage`, as DevTools does.
- **A mark's timestamp is its start time.** Chrome writes a mark at its start time and keeps the call in `args.data.callTime`. Without `callTime`, an older Chrome wrote the call time, so a custom `args.data.startTime` is added to the navigation start with the same `navigationId`.
- **A mark set more than once** starts the strip at its first time, and ends it at its first time after the start.
- **Anchors have a text form** (`navigation-start`, `mark:tap`, `500ms`), read and written by `trace-core`. The WebMCP tools use it now and a CLI can use it later.
- **Fall back, don't fail.** If the trace does not have an anchor, or the end is not after the start, the strip uses the first or last screenshot and `resolveFilmStripRange` lists the anchor in `unresolved`. The page says so above the strip. The WebMCP tool rejects such a change instead, because an agent can pick again.
- **Interval sampling runs to the first step at or after the end,** so the last frame shows the screen once the end event has passed. Before, a window stopped at the last step before its end, while a strip without a window already went one step past.

## Consequences

- A strip of a navigation reads as "time after the navigation" without any arithmetic, and the settings carry over to another trace of the same journey because they name events, not times.
- The settings dialog lists only the events a trace has, so a trace recorded without them looks the same as before.
- The WebMCP settings changed from `timeRangeStartMs`, `timeRangeEndMs` and `timeRangeEnabled` to `start` and `end`. Agents written against the old names break; the tools are experimental (ADR 0010).
- A window with interval sampling may now end one step later than before. The screenshots up to that last step are kept, so it shows what was on screen then.
- A strip samples at most 5000 frames (`MAX_SAMPLED_FRAMES`), so a typo such as an end hours after the start cannot hang the page. Time anchors too large to be a number are rejected.
- Soft navigation start and first input take the first one in the trace. Choosing a later one needs a mark.
