import { toDataUri, type FilmStripFrame } from "@trace-convenience/trace-core";

/** Decodes the frames' screenshots, in order. Rejects when one cannot be decoded. */
export function loadFrameImages(
  frames: readonly Pick<FilmStripFrame, "data" | "format" | "timestamp" | "relativeTime">[],
): Promise<HTMLImageElement[]> {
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
