/** An image a renderer can draw: an `<img>` in the browser, a decoded image in Node. */
export interface PaintImage {
  readonly width: number;
  readonly height: number;
}

/**
 * The part of the Canvas 2D API the painters use. A browser's
 * `CanvasRenderingContext2D` and Node canvas packages both have it, so the web
 * app and the CLI draw the same picture from the same code.
 */
export interface PaintContext<Image extends PaintImage = PaintImage> {
  fillStyle: unknown;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  drawImage(image: Image, x: number, y: number, width: number, height: number): void;
  beginPath(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  fill(): void;
}

/** The size of the canvas a painter needs. */
export interface PaintSize {
  width: number;
  height: number;
}

export type PaintTheme = "light" | "dark";

export interface ThemeColors {
  background: string;
  /** Behind a frame, where its image does not fill the cell. */
  cell: string;
  text: string;
  muted: string;
  /** Axis and timeline tracks. */
  rule: string;
  good: string;
  bad: string;
  /** Markers and neutral end lines. White text reads on it. */
  marker: string;
  markerText: string;
}

/** Colours of the exports. The marker colour is the PushBased primary 600 / 400. */
export const PAINT_THEMES: Record<PaintTheme, ThemeColors> = {
  light: {
    background: "#ffffff",
    cell: "#f3f4f6",
    text: "#111827",
    muted: "#6b7280",
    rule: "#d1d5db",
    good: "#15803d",
    bad: "#b91c1c",
    marker: "#7839ee",
    markerText: "#ffffff",
  },
  dark: {
    background: "#0d121c",
    cell: "#1f2937",
    text: "#f3f4f6",
    muted: "#9ca3af",
    rule: "#374151",
    good: "#4ade80",
    bad: "#f87171",
    marker: "#9b8afb",
    markerText: "#0d121c",
  },
};

export const PAINT_FONT = "sans-serif";

/** Draws `image` inside the box, keeping its aspect ratio, centred. */
export function drawContained<Image extends PaintImage>(
  ctx: PaintContext<Image>,
  image: Image,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  if (image.width <= 0 || image.height <= 0) return;
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

/** Draws a label in a filled box that starts at `x` and stays inside `[0, maxX]`. */
export function drawChip(
  ctx: PaintContext,
  text: string,
  x: number,
  top: number,
  options: { height: number; fontSize: number; maxX: number; background: string; color: string },
): void {
  const { height, fontSize, maxX, background, color } = options;
  ctx.font = `600 ${fontSize}px ${PAINT_FONT}`;
  const width = ctx.measureText(text).width + fontSize;
  const left = Math.max(0, Math.min(x - 1, maxX - width));
  ctx.fillStyle = background;
  ctx.fillRect(left, top, width, height);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + fontSize / 2, top + height / 2);
  ctx.textBaseline = "alphabetic";
}

/** The widest aspect ratio (width / height) among the images, or `fallback` without any. */
export function widestAspect(images: readonly PaintImage[], fallback = 9 / 16): number {
  let widest = 0;
  for (const image of images) {
    if (image.height > 0) widest = Math.max(widest, image.width / image.height);
  }
  return widest || fallback;
}
