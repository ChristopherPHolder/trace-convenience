import * as gifencModule from "gifenc";

// Node loads gifenc's CommonJS build, whose functions are on the default
// export; Vite and bundlers load its ES build, with named exports.
const gifenc: typeof gifencModule.default =
  typeof (gifencModule as { quantize?: unknown }).quantize === "function"
    ? gifencModule
    : gifencModule.default;
const { GIFEncoder, applyPalette, quantize } = gifenc;

/** Frames to encode as a GIF, drawn one at a time so they are never all in memory. */
export interface GifSource {
  width: number;
  height: number;
  count: number;
  /** Draws frame `index` and returns its RGBA pixels. */
  render(index: number): Uint8ClampedArray;
  /** How long frame `index` shows, in ms. */
  delayMs(index: number): number;
}

/** The palette is built from at most this many frames, spread across the GIF. */
const PALETTE_SAMPLES = 16;

/**
 * Encodes frames as a GIF with one palette for all, so colours do not
 * flicker. The palette comes from a sample of the frames, and each frame is
 * drawn, encoded and dropped in turn, so memory stays bounded.
 */
export function encodeGif(source: GifSource): Uint8Array {
  const { width, height, count } = source;
  const frameBytes = width * height * 4;
  const samples =
    count <= PALETTE_SAMPLES
      ? Array.from({ length: count }, (_, i) => i)
      : Array.from({ length: PALETTE_SAMPLES }, (_, i) =>
          Math.round((i * (count - 1)) / (PALETTE_SAMPLES - 1)),
        );
  const combined = new Uint8ClampedArray(samples.length * frameBytes);
  samples.forEach((index, i) => combined.set(source.render(index), i * frameBytes));
  const palette = quantize(combined, 256, { format: "rgb444" });

  const gif = GIFEncoder();
  for (let index = 0; index < count; index++) {
    gif.writeFrame(applyPalette(source.render(index), palette), width, height, {
      palette,
      delay: source.delayMs(index),
    });
  }
  gif.finish();
  return gif.bytes();
}
