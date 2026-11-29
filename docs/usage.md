# Usage

## Capture a trace with screenshots

1. Open Chrome DevTools (`F12`, or `Cmd+Option+I` on macOS) and go to the **Performance** panel.
2. Open the capture settings (the gear icon) and enable **Screenshots**.
3. Click **Record**, do what you want to capture, then click **Stop**.
4. Save the trace: right-click the timeline and choose **Save profile...**

Without the Screenshots option the trace has no frames, and the app shows "No screenshots found in this trace".

## Load the trace

Drop the JSON file on the upload zone, or click **Browse files**.

- Only `.json` files are accepted.
- The app holds one trace at a time. Loading another one replaces it.
- The trace is read and parsed in the browser. Nothing is sent to a server, and nothing is stored: a reload clears it.

The tabs under the file choose what to make from the trace: a **Film strip**, a **Flame chart**, or a comparison with other traces (**Compare**).

## Film strip

The strip shows the captured frames in order. Each frame has its time relative to the start of the strip. When the strip starts at an event, the header says what `0 ms` stands for.

**Settings** opens the options that decide which frames appear:

| Setting         | Default          | Effect                                                                                                                                                                                      |
| --------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixed intervals | On, 100 ms       | Re-samples the strip onto an even timeline, one frame per interval (10 ms to 2 s), each showing the latest screenshot at that moment                                                        |
| Start at        | First screenshot | Where `0 ms` is and the strip begins: the first screenshot, the navigation start, a soft navigation start, the first click or tap, a user timing mark, or a time after the first screenshot |
| End at          | Last screenshot  | Where the strip stops: the last screenshot, a time after the start, a user timing mark, the last LCP candidate or the last layout shift                                                     |
| Timestamps      | On               | Shows the time under each frame, in the strip and in both exports                                                                                                                           |

With fixed intervals off, the strip shows every screenshot at the time Chrome captured it, with the time since the previous frame.

**Start at** and **End at** list only the events the trace contains. The strip keeps one frame of context past each end: the first frame shows the screen at the moment of the start, and the last one shows it once the end has passed. If a trace does not have the chosen event, for example after loading another trace, the strip falls back to the first or last screenshot and says so above the frames.

### Markers

A marker is a vertical line at an exact time, labelled with a name and the time from the start of the strip. Frames are samples, so a moment usually falls between two of them; the line sits between those frames, as far along as the time is.

Add one under **Markers** in the settings: pick what it marks, and give it a label if the default (`FCP`, `LCP`, the mark's name, `Shift 0.12`) does not say enough. A mark set several times, and layout shifts, get a line for each time. **End here** ends the strip on the marker, so its last frame is the first one at or after that moment. The switch hides the markers without removing them.

The PNG draws the markers as lines between the frames with their labels above. The GIF shows a timeline under each frame, with a tick per marker and a dot for the frame on screen.

To start at a tap in your own recording, set a mark when it happens, for example `performance.mark("tap")` in the click handler, and pick it under **Start at**. A mark the page sets once its content is in place makes a good end.

## Preview

Click a frame to open it at full size.

| Key       | Action                 |
| --------- | ---------------------- |
| `←` / `→` | Previous or next frame |
| `F`       | Toggle fullscreen      |
| `Esc`     | Close the preview      |

## Download

Pick a format next to **Download**:

- **PNG**: one static image with the visible frames side by side.
- **GIF**: an animation of the visible frames, 500 ms per frame.

Both exports use the frames currently in the strip, so the interval, start and end settings apply to them.

## Compare

**Compare** stacks two to four traces as rows on one clock, for example today's page and a run with a fix, a cold and a cached navigation, or a soft and a hard navigation of the same URL. It starts with the loaded trace. **Add traces** adds the others; like the loaded one, they stay in your browser.

- **One clock.** Each row starts at its own **Start at** event, so `0 ms` is the tap or the navigation in every row, and frames line up in columns, one per **Interval**.
- **Each row ends at its own end.** The row that finishes sooner is shorter, and a line marks its exact end time.
- **A value per row.** The heading shows the time from start to end, for example `content stable 1.70s`, in green for the fastest row and red for the slowest.
- **Headings.** Type in a row's heading to rename it. The arrows reorder the rows; × removes one.
- **One axis** at the bottom replaces the time under each frame.

**Download** saves the comparison as a **PNG** (the rows on one axis) or a **GIF** (the rows side by side, playing in real time on the same clock, holding the end for two seconds). Both carry the **Title in the export**, for example what was recorded and under which network and CPU, and use the **Export theme**, light or dark.

## Flame chart

The **Flame chart** tab shows the page's main thread the way the Performance panel draws it: tasks on the top row and what ran inside them below. Trace events have the colour of their category, and JavaScript functions have one colour per script file.

| Colour | Category                                         |
| ------ | ------------------------------------------------ |
| Grey   | Task                                             |
| Yellow | Scripting: function calls, timers, events, GC    |
| Purple | Rendering: style, layout, pre-paint              |
| Green  | Painting: paint, commit, image decode            |
| Blue   | Loading: HTML and stylesheet parsing             |
| Pastel | JavaScript functions, one colour per script file |

A task longer than 50 ms is hatched in red from the 50 ms mark on. Hover a bar to read its full name, its duration, its self time and its script.

### Choose the part to keep

The overview above the chart shows the whole trace. Everything outside the selected range is left out of the chart and of the download.

| To                              | Do this                                                                |
| ------------------------------- | ---------------------------------------------------------------------- |
| Select a range                  | Drag across the overview                                               |
| Move an edge                    | Drag its handle, or focus it and press `←` `→` (`Shift` for big steps) |
| Move the range without resizing | Drag the tab on its top edge                                           |
| Set exact times                 | Type them in **Start (ms)** and **End (ms)**                           |
| Cut to one task or function     | Double-click its bar in the chart                                      |
| Include whole tasks only        | **Snap to tasks** widens the range to the tasks it cuts through        |
| See everything again            | **Whole trace**                                                        |

The start and end fields count from the start of the trace. The axis of the chart counts from the start of the range, so it reads as "how long", not "when".

**Durations on bars** writes each entry's duration after its name where there is room. Turn it off for a chart that shows names only.

### Download

- **Download SVG**: a vector image that stays sharp at any size and can be edited. It uses no web fonts or scripts, so it works in slides, documents and image editors.
- **PNG**: the same image at twice the size on screen.

Both are the chart as shown: the same range, 1200 px wide and as tall as the deepest call stack in it.

## Troubleshooting

| Message                                         | Cause                                                                        |
| ----------------------------------------------- | ---------------------------------------------------------------------------- |
| "Only JSON files are accepted"                  | The file name does not end in `.json`                                        |
| "Invalid JSON format"                           | The file is not valid JSON, for example a truncated download                 |
| "No screenshots found in this trace"            | The trace was recorded without the Screenshots option                        |
| "No main thread activity found in this trace"   | The file is not a Performance panel trace, or it has no renderer main thread |
| "There is nothing in this time range to export" | The selected range has no activity. Widen it or choose **Whole trace**.      |

Function names in the flame chart are the ones in the trace. A minified bundle shows minified names; the app does not apply source maps.
