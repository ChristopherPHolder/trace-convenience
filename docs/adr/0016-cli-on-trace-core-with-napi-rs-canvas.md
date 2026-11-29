# 0016. CLI on `trace-core`, drawn with `@napi-rs/canvas`

- Status: Accepted
- Date: 2026-11-29

## Context

Film strips and comparisons are made in batches: several runs of several journeys, regenerated whenever they are rerun. Clicking through the web app for each does not scale, and a separate script that redoes what the app does drifts from it. ADR 0009 planned a CLI on `trace-core`; ADR 0015 moved the painting there so a Node front end draws the same pictures.

The CLI must run in CI without a browser, read gzipped traces, and give scripts something to check.

## Decision

- **A `packages/cli` workspace package** with one binary, `trace-convenience`, and two commands: `film-strip` and `compare`. Their options mirror the web app's settings: start and end anchors, markers, interval, timestamps, theme, and for `compare` labels and a title. Anchors and markers use `trace-core`'s text forms (ADR 0012, 0013).
- **`@napi-rs/canvas` draws.** It ships prebuilt binaries for Linux, macOS and Windows, needs no system libraries or install scripts, and its context satisfies `PaintContext`. `node-canvas` needs Cairo on the machine; a headless browser is far heavier.
- **`gifenc` encodes GIFs,** as in the web app, so the palette handling is the same.
- **`node:util` `parseArgs` reads the command line.** The options are few, and it adds no dependency.
- **`--json` prints times, not images:** the resolved start and end, every frame and marker time, and the trace's events, so a script can assert on them. Messages go to stderr, so stdout stays parseable.
- **Missing anchors fail the run.** The web app falls back to the screenshots and says so; a batch run should stop instead of silently drawing the wrong window. The error lists what the trace has. Usage mistakes exit with 2, failures with 1.
- **Gzip by content.** A trace is gunzipped when its first bytes are the gzip magic, whatever its name. A trace saved as a bare array of events is accepted too.
- **`trace-core` is bundled into `dist/cli.mjs`.** Its workspace exports point at TypeScript source, which Node cannot load.

## Consequences

- One command regenerates a strip or a comparison, in CI as on a laptop, and looks like the web app's export.
- `@napi-rs/canvas` is a native package; a platform without a prebuilt binary cannot run the CLI.
- Fonts come from the machine, so text can differ slightly from the browser's.
- The MCP server and recording traces stay out of scope.
