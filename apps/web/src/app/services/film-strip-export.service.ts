import { Injectable, inject } from "@angular/core";
import {
  measureFilmStrip,
  measureFilmStripFrame,
  paintFilmStrip,
  paintFilmStripFrame,
  type FilmStripFrame,
  type FilmStripMarker,
  type FilmStripPaintOptions,
} from "@trace-convenience/trace-core";
import { downloadBlob } from "./download";
import { FilmStripSettingsService } from "./film-strip-settings.service";
import { loadFrameImages } from "./frame-images";
import { encodeGif } from "./gif";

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

/**
 * Draws film strip frames with trace-core's painters on a canvas and downloads
 * the result. The PNG is one image with the frames side by side; the GIF shows
 * them one after another.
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
  async download(
    format: FilmStripExportFormat,
    frames: readonly FilmStripFrame[],
    markers: readonly FilmStripMarker[] = [],
  ): Promise<FilmStripExport> {
    if (frames.length === 0) throw new Error("There are no frames to export.");

    const settings = this.settingsService.getSettings();
    const options: FilmStripPaintOptions = {
      frameHeight: settings.exportImageHeight,
      padding: settings.exportPadding,
      showTimestamps: settings.exportShowTimestamps,
      markers: settings.showMarkers ? markers : [],
    };
    const images = await loadFrameImages(frames);

    if (format === "png") {
      const size = measureFilmStrip(images, options);
      const ctx = context(size.width, size.height);
      paintFilmStrip<HTMLImageElement>(ctx, frames, images, options);
      const blob = await new Promise<Blob | null>((resolve) =>
        ctx.canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("The browser could not encode the PNG.");
      return { fileName: save(blob, "png"), format, frameCount: frames.length, ...size };
    }

    const size = measureFilmStripFrame(images, options);
    const ctx = context(size.width, size.height);
    const blob = await encodeGif({
      ...size,
      count: frames.length,
      render: (index) => {
        paintFilmStripFrame<HTMLImageElement>(ctx, frames, images, index, options);
        return ctx.getImageData(0, 0, size.width, size.height).data;
      },
      delayMs: () => GIF_FRAME_DELAY_MS,
    });
    return { fileName: save(blob, "gif"), format, frameCount: frames.length, ...size };
  }
}

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error("This browser cannot draw on a 2D canvas.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Saves `blob` and returns the file name it used. */
function save(blob: Blob, extension: FilmStripExportFormat): string {
  const fileName = `film-strip-${Date.now()}.${extension}`;
  downloadBlob(blob, fileName);
  return fileName;
}
