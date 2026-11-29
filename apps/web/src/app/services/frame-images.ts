import { toDataUri, type FilmStripFrame } from "@trace-convenience/trace-core";

/**
 * Decodes the frames' screenshots, in order. Interval sampling repeats a
 * screenshot across many frames, so each distinct screenshot is decoded once
 * and its image reused. Rejects when one cannot be decoded.
 */
export function loadFrameImages(
  frames: readonly Pick<FilmStripFrame, "data" | "format" | "timestamp" | "relativeTime">[],
): Promise<HTMLImageElement[]> {
  const decoded = new Map<string, Promise<HTMLImageElement>>();
  return Promise.all(
    frames.map((frame) => {
      let image = decoded.get(frame.data);
      if (!image) {
        image = new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () =>
            reject(new Error(`Could not load the frame at ${frame.relativeTime}.`));
          img.src = toDataUri(frame);
        });
        decoded.set(frame.data, image);
      }
      return image;
    }),
  );
}
