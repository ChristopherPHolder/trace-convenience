import { createCanvas, loadImage, type Image, type SKRSContext2D } from "@napi-rs/canvas";
import type { FilmStripFrame, PaintSize } from "@trace-convenience/trace-core";
import { CliError } from "./errors";
import { encodeGif, type GifFrame } from "./gif";

export type { Image };

/** Decodes the frames' screenshots, in order. */
export async function decodeFrames(
  frames: readonly Pick<FilmStripFrame, "data" | "relativeTime">[],
): Promise<Image[]> {
  return Promise.all(
    frames.map(async (frame) => {
      try {
        return await loadImage(Buffer.from(frame.data, "base64"));
      } catch {
        throw new CliError(`Could not decode the screenshot at ${frame.relativeTime}.`);
      }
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

/** Paints `count` frames on one canvas and encodes them as a GIF. */
export function renderGif(
  size: PaintSize,
  count: number,
  paint: (ctx: SKRSContext2D, index: number) => void,
  delayMs: (index: number) => number,
): Uint8Array {
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d");
  const frames: GifFrame[] = [];
  for (let index = 0; index < count; index++) {
    paint(ctx, index);
    frames.push({
      data: ctx.getImageData(0, 0, size.width, size.height).data,
      ...size,
      delayMs: delayMs(index),
    });
  }
  return encodeGif(frames);
}
