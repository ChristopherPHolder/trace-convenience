import type { FilmStripFrame } from "../film-strip";
import { estimateLabelWidth, stackLabels, type FilmStripMarker } from "../markers";
import {
  PAINT_FONT,
  PAINT_THEMES,
  drawChip,
  type PaintContext,
  type PaintImage,
  type PaintSize,
  type PaintTheme,
} from "./canvas";

export interface FilmStripPaintOptions {
  /** Height of a frame in the still image, in px. The GIF draws them twice as tall. */
  frameHeight?: number;
  /** Space around and between the frames of the still image, in px. */
  padding?: number;
  /** Write each frame's time under it. */
  showTimestamps?: boolean;
  /** Markers to draw. Pass none to leave them out. */
  markers?: readonly FilmStripMarker[];
  theme?: PaintTheme;
}

type Frame = Pick<FilmStripFrame, "relativeTime">;

const MARKER_ROW = 20;
const GIF_MARKER_ROW = 36;
const GIF_MARGIN = 24;
const GIF_LABEL_FONT_SIZE = 20;

function laneCount(markers: readonly FilmStripMarker[]): number {
  return markers.reduce((lanes, marker) => Math.max(lanes, marker.lane + 1), 0);
}

function stillLayout(images: readonly PaintImage[], options: FilmStripPaintOptions) {
  const frameHeight = options.frameHeight ?? 200;
  const padding = options.padding ?? 10;
  const textHeight = (options.showTimestamps ?? true) ? 30 : 0;
  const markerHeight = laneCount(options.markers ?? []) * MARKER_ROW;
  const widths = images.map((image) =>
    image.height > 0 ? (frameHeight * image.width) / image.height : 0,
  );
  return {
    frameHeight,
    padding,
    textHeight,
    markerHeight,
    widths,
    width: Math.round(widths.reduce((sum, width) => sum + width + padding, padding)),
    height: markerHeight + frameHeight + textHeight + padding * 2,
  };
}

/** The canvas size `paintFilmStrip` needs. */
export function measureFilmStrip(
  images: readonly PaintImage[],
  options: FilmStripPaintOptions = {},
): PaintSize {
  const { width, height } = stillLayout(images, options);
  return { width, height };
}

/**
 * Paints the strip as one image: the frames side by side, each time under
 * its frame, and each marker as a line between the frames' centres with its
 * label in its row above them. `images[i]` is the image of `frames[i]`.
 */
export function paintFilmStrip<Image extends PaintImage>(
  ctx: PaintContext<Image>,
  frames: readonly Frame[],
  images: readonly Image[],
  options: FilmStripPaintOptions = {},
): void {
  const colors = PAINT_THEMES[options.theme ?? "light"];
  const layout = stillLayout(images, options);
  const { frameHeight, padding, widths, width, height } = layout;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);

  const imageTop = padding + layout.markerHeight;
  const centers: number[] = [];
  let x = padding;
  images.forEach((image, i) => {
    ctx.drawImage(image, x, imageTop, widths[i], frameHeight);
    centers.push(x + widths[i] / 2);
    if (layout.textHeight > 0) {
      ctx.fillStyle = colors.text;
      ctx.font = `14px ${PAINT_FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(frames[i].relativeTime, x + widths[i] / 2, imageTop + frameHeight + 20);
    }
    x += widths[i] + padding;
  });

  for (const marker of options.markers ?? []) {
    const markerX = xBetween(centers, marker.position);
    const top = padding + marker.lane * MARKER_ROW;
    ctx.fillStyle = colors.marker;
    ctx.fillRect(markerX - 1, top, 2, imageTop + frameHeight - top);
    drawChip(ctx, `${marker.label} · ${marker.time}`, markerX, top, {
      height: MARKER_ROW - 2,
      fontSize: 12,
      maxX: width,
      background: colors.marker,
      color: colors.markerText,
    });
  }
}

function frameLayout(images: readonly PaintImage[], options: FilmStripPaintOptions) {
  const imageHeight = (options.frameHeight ?? 200) * 2;
  const first = images[0];
  const width =
    first && first.height > 0 ? Math.round((imageHeight * first.width) / first.height) : 0;
  const textHeight = (options.showTimestamps ?? true) ? 60 : 0;
  const markers = options.markers ?? [];
  // The timeline squeezes the whole strip into one frame's width, so its
  // label rows are worked out at that scale, not taken from the strip's.
  const span = Math.max(1, images.length - 1);
  const xAt = (position: number) => GIF_MARGIN + (position / span) * (width - GIF_MARGIN * 2);
  const lanes = stackLabels(
    markers.map((marker) => {
      const labelWidth = estimateLabelWidth(
        `${marker.label} · ${marker.time}`,
        GIF_LABEL_FONT_SIZE,
      );
      // Where drawChip draws the box: shifted left to stay inside the frame.
      return {
        x: Math.max(0, Math.min(xAt(marker.position) - 1, width - labelWidth)),
        width: labelWidth,
      };
    }),
  );
  const timelineHeight = markers.length > 0 ? 24 + (Math.max(...lanes) + 1) * GIF_MARKER_ROW : 0;
  return {
    imageHeight,
    textHeight,
    timelineHeight,
    xAt,
    lanes,
    width,
    height: imageHeight + textHeight + timelineHeight,
  };
}

/** The canvas size `paintFilmStripFrame` needs: the first image's shape, twice as tall. */
export function measureFilmStripFrame(
  images: readonly PaintImage[],
  options: FilmStripPaintOptions = {},
): PaintSize {
  const { width, height } = frameLayout(images, options);
  return { width, height };
}

/**
 * Paints one frame of the strip's GIF: the screenshot, its time, and when
 * there are markers a timeline with a tick per marker and a dot for this frame.
 */
export function paintFilmStripFrame<Image extends PaintImage>(
  ctx: PaintContext<Image>,
  frames: readonly Frame[],
  images: readonly Image[],
  index: number,
  options: FilmStripPaintOptions = {},
): void {
  const colors = PAINT_THEMES[options.theme ?? "light"];
  const layout = frameLayout(images, options);
  const { imageHeight, width, height } = layout;

  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(images[index], 0, 0, width, imageHeight);

  if (layout.textHeight > 0) {
    ctx.fillStyle = colors.text;
    ctx.font = `bold 24px ${PAINT_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(frames[index].relativeTime, width / 2, imageHeight + 40);
  }

  const markers = options.markers ?? [];
  if (markers.length === 0) return;

  const { xAt, lanes } = layout;
  const margin = GIF_MARGIN;
  const timelineTop = imageHeight + layout.textHeight;
  const trackY = timelineTop + layout.timelineHeight - 16;

  ctx.fillStyle = colors.rule;
  ctx.fillRect(margin, trackY - 2, width - margin * 2, 4);
  markers.forEach((marker, markerIndex) => {
    const x = xAt(marker.position);
    const top = timelineTop + 6 + lanes[markerIndex] * GIF_MARKER_ROW;
    ctx.fillStyle = colors.marker;
    ctx.fillRect(x - 2, top, 4, trackY + 6 - top);
    drawChip(ctx, `${marker.label} · ${marker.time}`, x, top, {
      height: 30,
      fontSize: GIF_LABEL_FONT_SIZE,
      maxX: width,
      background: colors.marker,
      color: colors.markerText,
    });
  });
  ctx.fillStyle = colors.text;
  ctx.beginPath();
  ctx.arc(xAt(index), trackY, 8, 0, Math.PI * 2);
  ctx.fill();
}

/** The x at a fractional frame index, between the centres of the frames around it. */
function xBetween(centers: readonly number[], position: number): number {
  const index = Math.min(Math.floor(position), centers.length - 1);
  const next = centers[Math.min(index + 1, centers.length - 1)];
  return centers[index] + (position - index) * (next - centers[index]);
}
