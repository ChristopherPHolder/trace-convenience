import { createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import type { FilmStripFrame, PaintSize } from "@trace-convenience/trace-core";
import { CliError } from "./errors";
import { encodeGif } from "./gif";

export type { Image };

/**
 * Decodes the frames' screenshots, in order. Interval sampling repeats a
 * screenshot across many frames, so each distinct one is decoded once and its
 * image reused.
 */
export async function decodeFrames(
  frames: readonly Pick<FilmStripFrame, "data" | "relativeTime">[],
): Promise<Image[]> {
  const decoded = new Map<string, Promise<Image>>();
  return Promise.all(
    frames.map((frame) => {
      let image = decoded.get(frame.data);
      if (!image) {
        image = loadImage(Buffer.from(frame.data, "base64")).catch(() => {
          throw new CliError(`Could not decode the screenshot at ${frame.relativeTime}.`);
        });
        decoded.set(frame.data, image);
      }
      return image;
    }),
  );
}

/** Paints one picture and encodes it as a PNG. */
export async function renderPng(
  size: PaintSize,
  paint: (ctx: SKRSContext2D) => void,
): Promise<Uint8Array> {
  const canvas = createCanvas(size.width, size.height);
  paint(canvas.getContext("2d"));
  return canvas.encode("png");
}

/** Paints `count` frames on one canvas, one at a time, and encodes them as a GIF. */
export function renderGif(
  size: PaintSize,
  count: number,
  paint: (ctx: SKRSContext2D, index: number) => void,
  delayMs: (index: number) => number,
): Uint8Array {
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d");
  return encodeGif({
    ...size,
    count,
    render: (index) => {
      paint(ctx, index);
      return ctx.getImageData(0, 0, size.width, size.height).data;
    },
    delayMs,
  });
}
