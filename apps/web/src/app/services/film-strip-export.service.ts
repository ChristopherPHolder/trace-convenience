import { Injectable, inject } from "@angular/core";
import {
  estimateLabelWidth,
  stackLabels,
  toDataUri,
  type FilmStripFrame,
  type FilmStripMarker,
} from "@trace-convenience/trace-core";
import { downloadBlob } from "./download";
import { FilmStripSettingsService } from "./film-strip-settings.service";

export type FilmStripExportFormat = "png" | "gif";

/** What a download produced. */
export interface FilmStripExport {
  fileName: string;
  format: FilmStripExportFormat;
  frameCount: number;
  /** Size of the image in pixels. */
  width: number;
  height: number;
}

/** Delay between the frames of the GIF, in ms. */
const GIF_FRAME_DELAY_MS = 500;

/** Markers use the primary button colour (`--color-primary-600`), which white text reads on. */
const MARKER_COLOR = "#7839ee";
const MARKER_TEXT_COLOR = "#ffffff";

/**
 * Draws film strip frames on a canvas and downloads the result. The PNG is one
 * image with the frames side by side; the GIF shows them one after another.
 */
@Injectable({
  providedIn: "root",
})
export class FilmStripExportService {
  private readonly settingsService = inject(FilmStripSettingsService);

  /**
   * Downloads `frames` in the given format, with `markers` when the settings
   * show them. Rejects when the image cannot be made.
   */
  download(
    format: FilmStripExportFormat,
    frames: readonly FilmStripFrame[],
    markers: readonly FilmStripMarker[] = [],
  ): Promise<FilmStripExport> {
    if (frames.length === 0) {
      return Promise.reject(new Error("There are no frames to export."));
    }
    const shown = this.settingsService.showMarkers() ? markers : [];
    return format === "gif" ? this.downloadGif(frames, shown) : this.downloadPng(frames, shown);
  }

  private async downloadPng(
    frames: readonly FilmStripFrame[],
    markers: readonly FilmStripMarker[],
  ): Promise<FilmStripExport> {
    // Create a canvas to composite all screenshots
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser cannot draw on a 2D canvas.");

    const settings = this.settingsService.getSettings();
    const padding = settings.exportPadding;
    const showTimestamps = settings.exportShowTimestamps;
    const textHeight = showTimestamps ? 30 : 0;
    const maxImageHeight = settings.exportImageHeight;
    const markerRow = 20;
    const markerHeight = laneCount(markers) * markerRow;

    const images = await loadImages(frames);

    // Calculate total width and set canvas size
    let totalWidth = 0;
    for (const img of images) {
      const aspectRatio = img.width / img.height;
      const scaledWidth = maxImageHeight * aspectRatio;
      totalWidth += scaledWidth + padding;
    }

    canvas.width = totalWidth + padding;
    canvas.height = markerHeight + maxImageHeight + textHeight + padding * 2;

    // Fill background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw each screenshot with its timestamp
    const imageTop = padding + markerHeight;
    const centers: number[] = [];
    let xOffset = padding;
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const frame = frames[i];
      const aspectRatio = img.width / img.height;
      const scaledWidth = maxImageHeight * aspectRatio;

      // Draw image
      ctx.drawImage(img, xOffset, imageTop, scaledWidth, maxImageHeight);
      centers.push(xOffset + scaledWidth / 2);

      // Draw timestamp below if enabled
      if (showTimestamps) {
        ctx.fillStyle = "#1f2937";
        ctx.font = "14px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(frame.relativeTime, xOffset + scaledWidth / 2, imageTop + maxImageHeight + 20);
      }

      xOffset += scaledWidth + padding;
    }

    // Each marker is a line at its exact time between the frames' centres,
    // with its label in its row above the frames.
    for (const marker of markers) {
      const x = xBetween(centers, marker.position);
      const top = padding + marker.lane * markerRow;
      ctx.fillStyle = MARKER_COLOR;
      ctx.fillRect(x - 1, top, 2, imageTop + maxImageHeight - top);
      drawMarkerLabel(ctx, marker, x, top, markerRow - 2, 12, canvas.width);
    }

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("The browser could not encode the PNG.");

    return {
      fileName: save(blob, "png"),
      format: "png",
      frameCount: frames.length,
      width: canvas.width,
      height: canvas.height,
    };
  }

  private async downloadGif(
    frames: readonly FilmStripFrame[],
    markers: readonly FilmStripMarker[],
  ): Promise<FilmStripExport> {
    // gifenc is only needed here, so it stays out of the initial bundle.
    const { GIFEncoder, quantize, applyPalette } = await import("gifenc");

    const settings = this.settingsService.getSettings();
    const showTimestamps = settings.exportShowTimestamps;
    // Use higher resolution for better quality (2x the export height)
    const maxImageHeight = settings.exportImageHeight * 2;

    const images = await loadImages(frames);

    // Use first image to determine dimensions
    const firstImg = images[0];
    const aspectRatio = firstImg.width / firstImg.height;
    const scaledWidth = Math.round(maxImageHeight * aspectRatio);
    const textHeight = showTimestamps ? 60 : 0;
    // A timeline under the frames, with a tick per marker and the current frame.
    // It squeezes the whole strip into one frame's width, so its label rows
    // are worked out at that scale, not from the strip's rows.
    const gifLanes = timelineLanes(markers, frames.length, scaledWidth);
    const timelineHeight =
      markers.length > 0 ? 24 + (Math.max(...gifLanes) + 1) * GIF_MARKER_ROW : 0;
    const canvasHeight = maxImageHeight + textHeight + timelineHeight;

    // Create GIF encoder
    const gif = GIFEncoder();

    // Create a global palette from all frames for better color consistency
    const allImageData: Uint8ClampedArray[] = [];
    const frameCanvases: HTMLCanvasElement[] = [];

    // Pre-render all frames and collect image data
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const frame = frames[i];

      // Create canvas for this frame
      const canvas = document.createElement("canvas");
      canvas.width = scaledWidth;
      canvas.height = canvasHeight;
      const ctx = canvas.getContext("2d", {
        alpha: false,
        willReadFrequently: true,
      });
      if (!ctx) continue;

      // Enable image smoothing for better quality
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      // Fill background
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw image with high quality scaling
      ctx.drawImage(img, 0, 0, scaledWidth, maxImageHeight);

      // Draw timestamp if enabled
      if (showTimestamps) {
        ctx.fillStyle = "#1f2937";
        ctx.font = "bold 24px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(frame.relativeTime, scaledWidth / 2, maxImageHeight + 40);
      }

      if (markers.length > 0) {
        drawGifTimeline(ctx, markers, gifLanes, i, frames.length, {
          top: maxImageHeight + textHeight,
          width: scaledWidth,
          height: timelineHeight,
        });
      }

      // Store canvas and collect image data
      frameCanvases.push(canvas);
      const imageData = ctx.getImageData(0, 0, scaledWidth, canvasHeight);
      allImageData.push(imageData.data);
    }

    if (frameCanvases.length === 0) throw new Error("This browser cannot draw on a 2D canvas.");

    // Create a global palette from all frames for consistent colors
    const combinedData = new Uint8ClampedArray(
      allImageData.reduce((acc, data) => acc + data.length, 0),
    );
    let offset = 0;
    for (const data of allImageData) {
      combinedData.set(data, offset);
      offset += data.length;
    }
    const globalPalette = quantize(combinedData, 256, { format: "rgb444" });

    // Process each frame with the global palette
    for (const canvas of frameCanvases) {
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      const imageData = ctx.getImageData(0, 0, scaledWidth, canvasHeight);
      const index = applyPalette(imageData.data, globalPalette);

      gif.writeFrame(index, scaledWidth, canvasHeight, {
        palette: globalPalette,
        delay: GIF_FRAME_DELAY_MS,
      });
    }

    // Finish encoding
    gif.finish();

    // Convert to proper Uint8Array for Blob
    const blob = new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });

    return {
      fileName: save(blob, "gif"),
      format: "gif",
      frameCount: frameCanvases.length,
      width: scaledWidth,
      height: canvasHeight,
    };
  }
}

/** Rows of marker labels. */
function laneCount(markers: readonly FilmStripMarker[]): number {
  return markers.reduce((lanes, marker) => Math.max(lanes, marker.lane + 1), 0);
}

/** The x at a fractional frame index, between the centres of the frames around it. */
function xBetween(centers: readonly number[], position: number): number {
  const index = Math.min(Math.floor(position), centers.length - 1);
  const next = centers[Math.min(index + 1, centers.length - 1)];
  return centers[index] + (position - index) * (next - centers[index]);
}

/** Where a label box starting at `x` is drawn, shifted left to stay inside `[0, maxX]`. */
function clampLabelLeft(x: number, width: number, maxX: number): number {
  return Math.max(0, Math.min(x - 1, maxX - width));
}

/** Draws a marker's label in a box that starts at `x` and stays inside the image. */
function drawMarkerLabel(
  ctx: CanvasRenderingContext2D,
  marker: FilmStripMarker,
  x: number,
  top: number,
  height: number,
  fontSize: number,
  maxWidth: number,
): void {
  const text = `${marker.label} · ${marker.time}`;
  ctx.font = `600 ${fontSize}px sans-serif`;
  const width = ctx.measureText(text).width + fontSize;
  const left = clampLabelLeft(x, width, maxWidth);
  ctx.fillStyle = MARKER_COLOR;
  ctx.fillRect(left, top, width, height);
  ctx.fillStyle = MARKER_TEXT_COLOR;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, left + fontSize / 2, top + height / 2);
  ctx.textBaseline = "alphabetic";
}

const GIF_TIMELINE_MARGIN = 24;
const GIF_MARKER_ROW = 36;
const GIF_LABEL_FONT_SIZE = 20;

/** Where a fractional frame index lands on the GIF's timeline. */
function timelineX(frameCount: number, width: number): (position: number) => number {
  const span = Math.max(1, frameCount - 1);
  return (position) => GIF_TIMELINE_MARGIN + (position / span) * (width - GIF_TIMELINE_MARGIN * 2);
}

/** The label row of each marker on the GIF's timeline, so no label covers another. */
function timelineLanes(
  markers: readonly FilmStripMarker[],
  frameCount: number,
  width: number,
): number[] {
  const xAt = timelineX(frameCount, width);
  return stackLabels(
    markers.map((marker) => {
      const labelWidth = estimateLabelWidth(
        `${marker.label} · ${marker.time}`,
        GIF_LABEL_FONT_SIZE,
      );
      // Where the box is drawn: shifted left to stay inside the frame, as drawMarkerLabel does.
      return { x: clampLabelLeft(xAt(marker.position), labelWidth, width), width: labelWidth };
    }),
  );
}

/**
 * Draws the GIF's timeline: a track across the frame, a tick and label per
 * marker, and a dot where the current frame is.
 */
function drawGifTimeline(
  ctx: CanvasRenderingContext2D,
  markers: readonly FilmStripMarker[],
  lanes: readonly number[],
  frameIndex: number,
  frameCount: number,
  box: { top: number; width: number; height: number },
): void {
  const xAt = timelineX(frameCount, box.width);
  const margin = GIF_TIMELINE_MARGIN;
  const trackY = box.top + box.height - 16;

  ctx.fillStyle = "#e5e7eb";
  ctx.fillRect(margin, trackY - 2, box.width - margin * 2, 4);

  markers.forEach((marker, index) => {
    const x = xAt(marker.position);
    const top = box.top + 6 + lanes[index] * GIF_MARKER_ROW;
    ctx.fillStyle = MARKER_COLOR;
    ctx.fillRect(x - 2, top, 4, trackY + 6 - top);
    drawMarkerLabel(ctx, marker, x, top, 30, GIF_LABEL_FONT_SIZE, box.width);
  });

  ctx.fillStyle = "#1f2937";
  ctx.beginPath();
  ctx.arc(xAt(frameIndex), trackY, 8, 0, Math.PI * 2);
  ctx.fill();
}

function loadImages(frames: readonly FilmStripFrame[]): Promise<HTMLImageElement[]> {
  return Promise.all(
    frames.map(
      (frame) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () =>
            reject(new Error(`Could not load the frame at ${frame.relativeTime}.`));
          img.src = toDataUri(frame);
        }),
    ),
  );
}

/** Saves `blob` and returns the file name it used. */
function save(blob: Blob, extension: FilmStripExportFormat): string {
  const fileName = `film-strip-${Date.now()}.${extension}`;
  downloadBlob(blob, fileName);
  return fileName;
}
