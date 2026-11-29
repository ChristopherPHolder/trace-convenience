import type { ComparisonLayout, ComparisonRow, ComparisonVerdict } from "../comparison";
import { estimateLabelWidth } from "../markers";
import { formatTimestamp } from "../time";
import {
  PAINT_FONT,
  PAINT_THEMES,
  drawChip,
  drawContained,
  widestAspect,
  type PaintContext,
  type PaintImage,
  type PaintSize,
  type PaintTheme,
  type ThemeColors,
} from "./canvas";

export interface ComparisonPaintOptions {
  /** A line above the rows: what was recorded and under which conditions. */
  title?: string;
  theme?: PaintTheme;
  /** Height of a frame in the still image, in px. The GIF draws them twice as tall. */
  frameHeight?: number;
}

const PADDING = 24;
const TITLE_HEIGHT = 44;
const HEADING_HEIGHT = 30;
const ROW_GAP = 18;
const CELL_GAP = 4;
const AXIS_HEIGHT = 36;
const MARKER_ROW = 18;
const MIN_WIDTH = 480;

/**
 * The largest canvas side and area the exports use. Browsers refuse larger
 * canvases (Chrome and Firefox at 32,767 px a side, Safari at less), so a
 * still image of a long comparison shrinks its frames to fit.
 */
export const MAX_PAINT_SIDE = 16_384;
export const MAX_PAINT_AREA = 64_000_000;
/** Frames in the still image are not shrunk below this height, in px. */
const MIN_FRAME_HEIGHT = 40;

/** Round intervals to suggest, in ms. Past these, whole seconds. */
const SUGGESTED_INTERVALS_MS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10_000];

interface StillGeometry extends PaintSize {
  cellWidth: number;
  frameHeight: number;
  titleHeight: number;
  rowHeight: number;
}

function stillGeometry(
  layout: ComparisonLayout,
  images: readonly (readonly PaintImage[])[],
  options: ComparisonPaintOptions,
): StillGeometry {
  const aspect = widestAspect(images.flat());
  const columns = Math.max(1, layout.columns);
  const rows = Math.max(1, layout.rows.length);
  const titleHeight = options.title ? TITLE_HEIGHT : 0;
  // The headings and the title must fit too, not only the frames.
  const textWidth = Math.max(
    options.title ? estimateLabelWidth(options.title, 20) : 0,
    ...layout.rows.map(
      (row) => estimateLabelWidth(row.label, 16) + estimateLabelWidth(row.value, 16),
    ),
  );
  const geometryAt = (frameHeight: number): StillGeometry => {
    const cellWidth = Math.max(1, Math.round(frameHeight * aspect));
    const rowHeight = HEADING_HEIGHT + frameHeight;
    return {
      cellWidth,
      frameHeight,
      titleHeight,
      rowHeight,
      width: Math.ceil(
        Math.max(
          MIN_WIDTH,
          PADDING * 2 + textWidth,
          PADDING * 2 + columns * cellWidth + (columns - 1) * CELL_GAP,
        ),
      ),
      height: PADDING * 2 + titleHeight + rows * rowHeight + (rows - 1) * ROW_GAP + AXIS_HEIGHT,
    };
  };

  let geometry = geometryAt(options.frameHeight ?? 160);
  if (fits(geometry)) return geometry;

  // Too big for a canvas: shrink the frames to fit, down to a floor.
  const scale = Math.min(
    MAX_PAINT_SIDE / geometry.width,
    MAX_PAINT_SIDE / geometry.height,
    Math.sqrt(MAX_PAINT_AREA / (geometry.width * geometry.height)),
  );
  let frameHeight = Math.floor(geometry.frameHeight * scale);
  while (frameHeight >= MIN_FRAME_HEIGHT) {
    geometry = geometryAt(frameHeight);
    if (fits(geometry)) return geometry;
    frameHeight--;
  }
  const smallest = geometryAt(MIN_FRAME_HEIGHT);
  const maxColumns = Math.max(
    2,
    Math.floor((MAX_PAINT_SIDE - PADDING * 2 + CELL_GAP) / (smallest.cellWidth + CELL_GAP)),
  );
  const needed = (layout.intervalMs * (columns - 1)) / (maxColumns - 1);
  const suggestion =
    SUGGESTED_INTERVALS_MS.find((ms) => ms >= needed) ?? Math.ceil(needed / 1000) * 1000;
  throw new Error(
    `The comparison has ${columns} columns, too many for one image. Use an interval of ${suggestion} ms or more.`,
  );
}

function fits(size: PaintSize): boolean {
  return (
    size.width <= MAX_PAINT_SIDE &&
    size.height <= MAX_PAINT_SIDE &&
    size.width * size.height <= MAX_PAINT_AREA
  );
}

/**
 * The canvas size `paintComparison` needs. A long comparison gets smaller
 * frames so the canvas stays within `MAX_PAINT_SIDE` and `MAX_PAINT_AREA`; one
 * too long even then throws, suggesting an interval that fits.
 */
export function measureComparison(
  layout: ComparisonLayout,
  images: readonly (readonly PaintImage[])[],
  options: ComparisonPaintOptions = {},
): PaintSize {
  const { width, height } = stillGeometry(layout, images, options);
  return { width, height };
}

/**
 * Paints the comparison as one image: the title, each row with its heading,
 * value and frames in shared columns, a line at each row's end, and one time
 * axis at the bottom. `images[row][i]` is the image of `layout.rows[row].frames[i]`.
 */
export function paintComparison<Image extends PaintImage>(
  ctx: PaintContext<Image>,
  layout: ComparisonLayout,
  images: readonly (readonly Image[])[],
  options: ComparisonPaintOptions = {},
): void {
  const colors = PAINT_THEMES[options.theme ?? "light"];
  const geometry = stillGeometry(layout, images, options);
  const { cellWidth, frameHeight, width, height } = geometry;
  const pitch = cellWidth + CELL_GAP;
  const center = (column: number) => PADDING + cellWidth / 2 + column * pitch;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  let y = PADDING;
  if (options.title) {
    ctx.fillStyle = colors.text;
    ctx.font = `600 20px ${PAINT_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(options.title, PADDING, y + 14);
    y += geometry.titleHeight;
  }

  layout.rows.forEach((row, rowIndex) => {
    paintHeading(ctx, row, PADDING, y + 15, colors, 16);
    const top = y + HEADING_HEIGHT;

    row.frames.forEach((_, column) => {
      const x = PADDING + column * pitch;
      ctx.fillStyle = colors.cell;
      ctx.fillRect(x, top, cellWidth, frameHeight);
      const image = images[rowIndex]?.[column];
      if (image) drawContained(ctx, image, x, top, cellWidth, frameHeight);
    });

    for (const marker of row.markers) {
      const x = center(marker.position);
      const chipTop = top + 4 + marker.lane * MARKER_ROW;
      ctx.fillStyle = colors.marker;
      ctx.fillRect(x - 1, top, 2, frameHeight);
      drawChip(ctx, `${marker.label} · ${marker.time}`, x, chipTop, {
        height: MARKER_ROW - 2,
        fontSize: 11,
        maxX: width,
        background: colors.marker,
        color: colors.markerText,
      });
    }

    if (row.range) {
      ctx.fillStyle = verdictColor(row.verdict, colors);
      ctx.fillRect(center(row.endColumn) - 1.5, top - 6, 3, frameHeight + 12);
    }

    y += geometry.rowHeight + (rowIndex < layout.rows.length - 1 ? ROW_GAP : 0);
  });

  // One axis for every row, its ticks on the column centres.
  const axisY = y + 10;
  const columns = Math.max(1, layout.columns);
  ctx.fillStyle = colors.rule;
  ctx.fillRect(PADDING, axisY, center(columns - 1) - PADDING + cellWidth / 2, 1);
  ctx.font = `12px ${PAINT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const tick of layout.ticks) {
    const x = center(tick.column);
    ctx.fillStyle = colors.rule;
    ctx.fillRect(x - 0.5, axisY, 1, tick.label ? 6 : 3);
    if (tick.label) {
      ctx.fillStyle = colors.muted;
      ctx.fillText(tick.label, x, axisY + 20);
    }
  }
}

interface GifGeometry extends PaintSize {
  panelWidth: number;
  imageHeight: number;
  titleHeight: number;
}

const GIF_HEADING = 34;
const GIF_VALUE = 36;
const GIF_CLOCK = 52;
const GIF_PANEL_GAP = 16;

function gifGeometry(
  layout: ComparisonLayout,
  images: readonly (readonly PaintImage[])[],
  options: ComparisonPaintOptions,
): GifGeometry {
  const imageHeight = (options.frameHeight ?? 160) * 2;
  // A panel is as wide as its image, or its heading or value if wider, so
  // the text does not run into the next panel.
  const panelWidth = Math.ceil(
    Math.max(
      imageHeight * widestAspect(images.flat()),
      ...layout.rows.map((row) =>
        Math.max(estimateLabelWidth(row.label, 22), estimateLabelWidth(row.value, 20)),
      ),
    ),
  );
  const panels = Math.max(1, layout.rows.length);
  const titleHeight = options.title ? TITLE_HEIGHT + 8 : 0;
  const titleWidth = options.title ? estimateLabelWidth(options.title, 26) : 0;
  return {
    panelWidth,
    imageHeight,
    titleHeight,
    width: Math.ceil(
      Math.max(
        MIN_WIDTH,
        PADDING * 2 + titleWidth,
        PADDING * 2 + panels * panelWidth + (panels - 1) * GIF_PANEL_GAP,
      ),
    ),
    height: PADDING * 2 + titleHeight + GIF_HEADING + imageHeight + GIF_VALUE + GIF_CLOCK,
  };
}

/** The canvas size `paintComparisonFrame` needs. */
export function measureComparisonFrame(
  layout: ComparisonLayout,
  images: readonly (readonly PaintImage[])[],
  options: ComparisonPaintOptions = {},
): PaintSize {
  const { width, height } = gifGeometry(layout, images, options);
  return { width, height };
}

/**
 * Paints one frame of the comparison GIF: the rows side by side at `column`,
 * so they play on the same clock. A row that has ended keeps its last frame
 * and shows its value in its verdict colour.
 */
export function paintComparisonFrame<Image extends PaintImage>(
  ctx: PaintContext<Image>,
  layout: ComparisonLayout,
  images: readonly (readonly Image[])[],
  column: number,
  options: ComparisonPaintOptions = {},
): void {
  const colors = PAINT_THEMES[options.theme ?? "light"];
  const { panelWidth, imageHeight, titleHeight, width, height } = gifGeometry(
    layout,
    images,
    options,
  );

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  if (options.title) {
    ctx.fillStyle = colors.text;
    ctx.font = `600 26px ${PAINT_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(options.title, PADDING, PADDING + 18);
  }

  const top = PADDING + titleHeight;
  layout.rows.forEach((row, rowIndex) => {
    const x = PADDING + rowIndex * (panelWidth + GIF_PANEL_GAP);
    ctx.fillStyle = colors.text;
    ctx.font = `600 22px ${PAINT_FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(row.label, x, top + GIF_HEADING / 2);

    const imageTop = top + GIF_HEADING;
    ctx.fillStyle = colors.cell;
    ctx.fillRect(x, imageTop, panelWidth, imageHeight);
    const shown = Math.min(column, row.frames.length - 1);
    const image = shown >= 0 ? images[rowIndex]?.[shown] : undefined;
    if (image) drawContained(ctx, image, x, imageTop, panelWidth, imageHeight);

    const done = row.range !== null && column >= row.endColumn;
    ctx.fillStyle = done ? verdictColor(row.verdict, colors) : colors.muted;
    ctx.font = `${done ? "700" : "400"} 20px ${PAINT_FONT}`;
    ctx.fillText(row.value, x, imageTop + imageHeight + GIF_VALUE / 2 + 4);
  });

  ctx.fillStyle = colors.text;
  ctx.font = `700 30px ${PAINT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    formatTimestamp(column * layout.intervalMs * 1000),
    width / 2,
    height - PADDING - GIF_CLOCK / 2 + 8,
  );
  ctx.textBaseline = "alphabetic";
}

/** Writes a row's label, then its value in its verdict colour. */
function paintHeading(
  ctx: PaintContext,
  row: ComparisonRow,
  x: number,
  y: number,
  colors: ThemeColors,
  fontSize: number,
): void {
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.text;
  ctx.font = `600 ${fontSize}px ${PAINT_FONT}`;
  ctx.fillText(row.label, x, y);
  const labelWidth = ctx.measureText(row.label).width;
  ctx.fillStyle = row.verdict === "neutral" ? colors.muted : verdictColor(row.verdict, colors);
  ctx.font = `${row.verdict === "neutral" ? "400" : "700"} ${fontSize}px ${PAINT_FONT}`;
  ctx.fillText(row.value, x + labelWidth + fontSize, y);
}

function verdictColor(verdict: ComparisonVerdict, colors: ThemeColors): string {
  switch (verdict) {
    case "good":
      return colors.good;
    case "bad":
      return colors.bad;
    case "neutral":
      return colors.marker;
  }
}
