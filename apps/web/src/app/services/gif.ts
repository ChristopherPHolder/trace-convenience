/** One frame of a GIF: RGBA pixels and how long it shows, in ms. */
export interface GifFrame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  delayMs: number;
}

/**
 * Encodes frames as a GIF with one palette for all of them, so colours do not
 * flicker between frames. gifenc is loaded on demand, out of the initial bundle.
 */
export async function encodeGif(frames: readonly GifFrame[]): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");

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
  return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
}
