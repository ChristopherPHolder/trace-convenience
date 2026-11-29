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
 * Encodes frames as a GIF with one palette for all of them, so colours do not
 * flicker between frames. The palette comes from a sample of the frames, and
 * each frame is drawn, encoded and dropped in turn, so memory stays bounded
 * however long the GIF is. gifenc is loaded on demand, out of the initial bundle.
 */
export async function encodeGif(source: GifSource): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import("gifenc");
  const { width, height, count } = source;
  const frameBytes = width * height * 4;

  const samples = paletteSamples(count);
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
  return new Blob([new Uint8Array(gif.bytes())], { type: "image/gif" });
}

/** Up to `PALETTE_SAMPLES` frame indexes, evenly spread, always with the first and last. */
export function paletteSamples(count: number): number[] {
  if (count <= PALETTE_SAMPLES) return Array.from({ length: count }, (_, i) => i);
  return Array.from({ length: PALETTE_SAMPLES }, (_, i) =>
    Math.round((i * (count - 1)) / (PALETTE_SAMPLES - 1)),
  );
}
