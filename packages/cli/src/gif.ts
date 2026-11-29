import * as gifencModule from "gifenc";

// Node loads gifenc's CommonJS build, whose functions are on the default
// export; Vite and bundlers load its ES build, with named exports.
const gifenc: typeof gifencModule.default =
  typeof (gifencModule as { quantize?: unknown }).quantize === "function"
    ? gifencModule
    : gifencModule.default;
const { GIFEncoder, applyPalette, quantize } = gifenc;

/** One frame of a GIF: RGBA pixels and how long it shows, in ms. */
export interface GifFrame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  delayMs: number;
}

/** Encodes frames as a GIF with one palette for all, so colours do not flicker. */
export function encodeGif(frames: readonly GifFrame[]): Uint8Array {
  const combined = new Uint8ClampedArray(frames.reduce((sum, frame) => sum + frame.data.length, 0));
  let offset = 0;
  for (const frame of frames) {
    combined.set(frame.data, offset);
    offset += frame.data.length;
  }
  const palette = quantize(combined, 256, { format: "rgb444" });

  const gif = GIFEncoder();
  for (const frame of frames) {
    gif.writeFrame(applyPalette(frame.data, palette), frame.width, frame.height, {
      palette,
      delay: frame.delayMs,
    });
  }
  gif.finish();
  return gif.bytes();
}
