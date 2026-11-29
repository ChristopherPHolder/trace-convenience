# 0014. Compare traces as rows on one clock

- Status: Accepted
- Date: 2026-11-29

## Context

The picture made most often in an audit is a comparison: the same navigation today and with a fix, cold and cached, or soft and hard, stacked so the reader sees which one finishes first. The film strip takes one trace, so each comparison was exported trace by trace and stitched together in a script, with headings, times and lines added by hand.

Start and end anchors (ADR 0012) and markers (ADR 0013) already say where a strip starts and ends and where moments fall. A comparison has to decide how rows share a clock and what each row reports.

## Decision

- **A shared interval, no free sampling.** Every row is sampled at the same interval, so column `k` is `k × interval` after each row's start, in every row. Without an interval, rows would have frames at unrelated times and could not share columns. If the longest row would need more than the 5000-frame sampling cap at the chosen interval, the layout uses the shortest round interval at which it fits, and the page says so, rather than cutting rows short of their end.
- **Each row starts at its own start event.** The start anchor is shared, but resolved per trace, so `0 ms` is each trace's own tap or navigation. Aligning on anything else, such as when content arrived, is out of scope.
- **Each row ends at its own end,** and runs to the first column at or after it, as a strip does. Rows are not padded to the longest one, so the faster row is visibly shorter. The layout's column count is the longest row's.
- **The value per row is its duration,** from its start to its end, named after the end anchor (`content stable 1.70s`, `LCP 968ms`). It is what the comparison is about, and it needs no metric the trace may not have.
- **Good and bad are relative.** The fastest rows are good, the slowest bad, and the rest, ties and a single row neutral. A comparison has no absolute threshold to judge against.
- **A fallback is never passed off as a measurement.** When a trace lacks the start or end, its row falls back to its screenshots, its value says so (`last frame 1.20s · no mark “done”`), and it is left out of good and bad. The value is what the exports draw, so they disclose it too.
- **A line per row at its exact end,** placed like a marker between column centres, and **one axis** for all rows, labelled at round times.
- **The layout lives in `trace-core`** (`layoutComparison`) with no DOM, so the CLI draws the same rows. The web app keeps the compared traces in `ComparisonService`, apart from the loaded trace, and the files never leave the browser (ADR 0001).
- **The GIF plays the rows side by side in real time,** one column per interval, and holds the end. Stacked rows on one axis suit a still image; a moving one reads better as panels racing each other.

## Consequences

- An audit comparison is one download, with headings, values, end lines, a title and a theme.
- Rows of different traces share the shared start and end anchors. A trace that lacks one falls back to its first or last screenshot, and its row says so on the page and in the exports.
- A row with a single screenshot is still sampled across its range, so it lines up with the others.
- Picking the median of several runs stays a step before loading.
- Comparing flame charts is not covered.
