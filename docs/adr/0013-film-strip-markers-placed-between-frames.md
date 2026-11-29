# 0013. Film strip markers placed between frames in `trace-core`

- Status: Accepted
- Date: 2026-11-29

## Context

A strip shows what was on screen, not when something happened. Pointing at a moment, such as "LCP fired here", meant drawing a line on the exported image by hand. Frames are sampled, so the moment usually falls between two of them, and a line on the nearest frame tells the reader the wrong time.

The page, the PNG and the GIF all need to show the same markers, and a CLI will draw them too.

## Decision

- **A marker is a source plus an optional label.** The sources are a user timing mark, FCP, the last LCP candidate, the layout shifts above a score, and a time after the start. They read the same `ParsedTrace.moments` as the start and end anchors (ADR 0012). A mark set several times, and the shifts, give one line each.
- **`trace-core` places them.** `layoutFilmStripMarkers` turns each marker into a fractional frame index: 2.5 is halfway between the third and fourth frames' times. It is linear between the frames' display times, so it is exact with interval sampling and still right between uneven frames without it. Markers outside the frames are left out.
- **Positions are in frames, not pixels.** Each renderer turns the index into x between the frames' centres: the page in percent of the track, the PNG from the frames' drawn positions. A renderer does not have to know about time.
- **Label rows are decided once.** Markers closer than one frame get their labels on different rows, so the page and the PNG stack them the same way.
- **The GIF shows a timeline.** A GIF frame is one screenshot, so there is no "between". Each frame gets a track with a tick per marker and a dot for the frame shown, from the same positions. The track squeezes the whole strip into one frame's width, so its label rows are worked out again at that scale with `stackLabels`.
- **Ending on a marker reuses the end anchors.** `markerEndAnchor` maps a marker to the end anchor of the same moment (`fcp` and `last-layout-shift:<score>` were added for this), so the strip's last frame is the first at or after it.
- **Markers have a text form** (`lcp`, `mark:done=Content stable`, `layout-shifts:0.05`), used by the WebMCP tool and later the CLI. `=` starts the label, so a mark name writes `=` as `\=` and `\` as `\\`.

## Consequences

- A strip can say "LCP at 968ms" without the reader matching frames to a table.
- The page places markers in percent of the track and assumes the frames of one trace share a size, which holds for screenshots of one viewport.
- Labels are not measured, so very long labels on markers just over a frame apart can still touch.
- Arbitrary annotations (arrows, boxes) stay out of scope.
