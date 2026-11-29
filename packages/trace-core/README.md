# trace-core

Framework-agnostic trace logic shared by every Trace Convenience front end: the web app, the CLI, and an MCP server next.

- `parseTrace(json)` extracts screenshots, timing metadata and the moments a strip can start or end at (navigation start, first input, user timing marks, LCP, layout shifts) from a Chrome DevTools trace.
- `resolveFilmStripRange(trace, { start, end })` turns start and end anchors such as `navigation-start` or `mark:done` into trace timestamps. `parseStartAnchor` and `parseEndAnchor` read them from text.
- `selectFilmStripFrames(screenshots, options)` picks film-strip frames with an optional window and fixed-interval sampling.
- `paintFilmStrip` and `paintFilmStripFrame` draw a strip and its GIF frames the same way.
- `layoutComparison(traces, options)` lays two to four traces out as rows on one clock; `paintComparison` and `paintComparisonFrame` draw it on any Canvas 2D context (`PaintContext`), in the browser or in Node.
- `layoutFilmStripMarkers(trace, markers, frames, range)` places markers (a mark, FCP, LCP, layout shifts or a time) between the frames, ready to draw. `parseMarker` reads them from text.
- Helpers: `toDataUri`, `mimeTypeOf`, `formatTimestamp`, `getTimeDelta`, `screenshotSpanMs`.
- `parseFlameChart(json)` builds the main thread's flame chart: the trace events DevTools draws, with the JavaScript frames of the CPU profile nested inside them.
- `layoutFlameChart(chart, options)` places the bars of a time range, and `renderFlameChartSvg(layout)` draws them as a standalone SVG.

```ts
import {
  layoutFlameChart,
  parseFlameChart,
  renderFlameChartSvg,
} from "@trace-convenience/trace-core";

const chart = parseFlameChart(JSON.parse(traceJson));
const layout = layoutFlameChart(chart, { timeRange: { startMs: 9900, endMs: 10650 } });
const svg = renderFlameChartSvg(layout);
```

No Angular, DOM or Node APIs are allowed here, so it runs in the browser and in Node. The `no-restricted-imports` override in the root `vite.config.ts` and the `lib: ["es2022"]` / `types: []` tsconfig enforce this.

```sh
vp run trace-core#test    # run the specs
vp run trace-core#build   # vp pack: dist/index.mjs + dist/index.d.mts
```

Inside the workspace, `exports` point at `src/index.ts` (tsdown `devExports`), so consumers need no build step. `publishConfig.exports` points at `dist`.
