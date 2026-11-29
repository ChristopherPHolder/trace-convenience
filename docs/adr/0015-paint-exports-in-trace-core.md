# 0015. Paint exports in `trace-core` through a canvas interface

- Status: Accepted
- Date: 2026-11-29

## Context

ADR 0009 kept rendering in the app: the PNG and GIF exports drew on a browser canvas, and a Node front end would need its own renderer. The planned CLI makes the same film strips and comparisons as the web app. Two copies of the drawing code would drift, and the issue for the CLI asks for the same layouts.

The Canvas 2D API is the same shape in the browser and in Node canvas packages, but `trace-core` may not use DOM types.

## Decision

- **`trace-core` defines `PaintContext`,** the few Canvas 2D calls the painters use (`fillRect`, `fillText`, `measureText`, `drawImage`, `arc`, ...), as a plain interface, generic over the image type. A browser `CanvasRenderingContext2D` and a Node canvas context both satisfy it, so nothing is wrapped.
- **Painters live in `trace-core/src/paint`** and draw a layout: they take a context, the layout and the decoded images, and decide every position, colour and font. Each comes with a `measure…` function for the canvas size.
- **Apps keep the platform parts:** creating the canvas, decoding images, encoding PNG and GIF, and saving the file.
- **Painters keep canvases within browser limits.** A still image is at most 16,384 px a side and 64 million px in all (`MAX_PAINT_SIDE`, `MAX_PAINT_AREA`). A long comparison shrinks its frames to fit, down to 40 px tall; past that, measuring throws and suggests an interval that fits. Widths also leave room for headings, values and the title.
- **Themes are part of the paint API** (`PAINT_THEMES`), so a light or dark export looks the same from both front ends.

## Consequences

- The web app and the CLI produce the same pictures from the same code, and the painters are tested in `trace-core` with a recording context, without a canvas.
- `trace-core` still has no DOM or Node dependency; the interface is plain TypeScript.
- Fonts come from the platform: `sans-serif` may differ slightly between a browser and Node.
- A painter can only use calls in `PaintContext`. Adding one means both platforms must have it, which every Canvas 2D implementation does.
