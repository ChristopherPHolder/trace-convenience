import { Injectable, inject } from "@angular/core";
import {
  measureComparison,
  measureComparisonFrame,
  paintComparison,
  paintComparisonFrame,
  type ComparisonLayout,
} from "@trace-convenience/trace-core";
import { ComparisonService } from "./comparison.service";
import { downloadBlob } from "./download";
import { loadFrameImages } from "./frame-images";
import { encodeGif, type GifFrame } from "./gif";

export type ComparisonExportFormat = "png" | "gif";

/** What a download produced. */
export interface ComparisonExport {
  fileName: string;
  format: ComparisonExportFormat;
  width: number;
  height: number;
}

/** The GIF holds its last frame this long, so the result can be read. */
const GIF_HOLD_MS = 2000;
/** GIF players ignore delays below 20 ms. */
const GIF_MIN_DELAY_MS = 20;

/**
 * Draws the comparison with trace-core's painters on a canvas and downloads
 * it. The PNG is the rows on one axis; the GIF plays them side by side.
 */
@Injectable({
  providedIn: "root",
})
export class ComparisonExportService {
  private readonly comparison = inject(ComparisonService);

  /** Downloads the comparison. Rejects when there is nothing to draw or the image cannot be made. */
  async download(format: ComparisonExportFormat): Promise<ComparisonExport> {
    const layout = this.comparison.layout();
    if (layout.columns === 0) throw new Error("There are no frames to export.");
    const images = await Promise.all(layout.rows.map((row) => loadFrameImages(row.frames)));
    const options = {
      title: this.comparison.title().trim() || undefined,
      theme: this.comparison.theme(),
    };

    if (format === "png") {
      const size = measureComparison(layout, images, options);
      const ctx = context(size.width, size.height);
      paintComparison<HTMLImageElement>(ctx, layout, images, options);
      const blob = await new Promise<Blob | null>((resolve) =>
        ctx.canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("The browser could not encode the PNG.");
      return { fileName: save(blob, "png"), format, ...size };
    }

    const size = measureComparisonFrame(layout, images, options);
    const ctx = context(size.width, size.height);
    const frames: GifFrame[] = [];
    for (let column = 0; column < layout.columns; column++) {
      paintComparisonFrame<HTMLImageElement>(ctx, layout, images, column, options);
      frames.push({
        data: ctx.getImageData(0, 0, size.width, size.height).data,
        ...size,
        delayMs: delayFor(layout, column),
      });
    }
    return { fileName: save(await encodeGif(frames), "gif"), format, ...size };
  }
}

/** The GIF plays in real time, one column per interval, and holds the end. */
function delayFor(layout: ComparisonLayout, column: number): number {
  return column === layout.columns - 1
    ? GIF_HOLD_MS
    : Math.max(GIF_MIN_DELAY_MS, layout.intervalMs);
}

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("This browser cannot draw on a 2D canvas.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

function save(blob: Blob, extension: ComparisonExportFormat): string {
  const fileName = `comparison-${Date.now()}.${extension}`;
  downloadBlob(blob, fileName);
  return fileName;
}
