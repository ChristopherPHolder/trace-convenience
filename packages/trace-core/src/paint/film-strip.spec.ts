import { describe, expect, it } from "vite-plus/test";
import type { FilmStripMarker } from "../markers";
import type { PaintContext, PaintImage } from "./canvas";
import {
  measureFilmStrip,
  measureFilmStripFrame,
  paintFilmStrip,
  paintFilmStripFrame,
} from "./film-strip";

const frames = [{ relativeTime: "0ms" }, { relativeTime: "100ms" }, { relativeTime: "200ms" }];
const images: PaintImage[] = frames.map(() => ({ width: 100, height: 200 }));
const marker: FilmStripMarker = {
  definition: 0,
  label: "LCP",
  timestamp: 0,
  offsetMs: 150,
  time: "150ms",
  position: 1.5,
  lane: 0,
};

function recorder() {
  const calls: { op: string; args: unknown[]; fillStyle?: unknown }[] = [];
  const ctx: PaintContext = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: (...args) => calls.push({ op: "fillRect", args, fillStyle: ctx.fillStyle }),
    fillText: (...args) => calls.push({ op: "fillText", args, fillStyle: ctx.fillStyle }),
    measureText: (text) => ({ width: text.length * 7 }),
    drawImage: (...args) => calls.push({ op: "drawImage", args }),
    beginPath: () => {},
    arc: (...args) => calls.push({ op: "arc", args }),
    fill: () => {},
  };
  const texts = () => calls.filter((call) => call.op === "fillText").map((call) => call.args[0]);
  return { ctx, calls, texts };
}

describe("paintFilmStrip", () => {
  it("measures the frames side by side, with room for timestamps and marker rows", () => {
    // Three 100 px frames (200 px at half the aspect) with 10 px padding.
    expect(measureFilmStrip(images)).toEqual({ width: 340, height: 250 });
    expect(measureFilmStrip(images, { showTimestamps: false, markers: [marker] })).toEqual({
      width: 340,
      height: 240,
    });
  });

  it("draws every frame with its time", () => {
    const { ctx, calls, texts } = recorder();

    paintFilmStrip(ctx, frames, images);

    expect(calls.filter((call) => call.op === "drawImage").map((call) => call.args[1])).toEqual([
      10, 120, 230,
    ]);
    expect(texts()).toEqual(["0ms", "100ms", "200ms"]);
  });

  it("draws a marker between the frames' centres with its label", () => {
    const { ctx, calls, texts } = recorder();

    paintFilmStrip(ctx, frames, images, { markers: [marker], theme: "dark" });

    expect(calls[0]).toMatchObject({ op: "fillRect", fillStyle: "#0d121c" });
    // Halfway between the centres of frames 1 (170) and 2 (280).
    const line = calls.find((call) => call.op === "fillRect" && call.args[2] === 2);
    expect(line?.args[0]).toBe(225 - 1);
    expect(texts()).toContain("LCP · 150ms");
  });
});

describe("paintFilmStripFrame", () => {
  it("measures the first image twice as tall, with the timestamp and timeline", () => {
    expect(measureFilmStripFrame(images)).toEqual({ width: 200, height: 460 });
    expect(measureFilmStripFrame(images, { markers: [marker] })).toEqual({
      width: 200,
      height: 460 + 24 + 36,
    });
  });

  it("stacks labels that would overlap on the squeezed timeline", () => {
    // Two markers a frame apart sit on one row of the strip, but only 11 px
    // apart on a 200 px timeline for 31 frames.
    const many = Array.from({ length: 31 }, (_, i) => ({ relativeTime: `${i}` }));
    const manyImages = many.map(() => ({ width: 100, height: 200 }));
    const close = [
      { ...marker, label: "FCP", position: 10, lane: 0 },
      { ...marker, label: "LCP", position: 12, lane: 0 },
    ];

    expect(measureFilmStripFrame(manyImages, { markers: close }).height).toBe(460 + 24 + 2 * 36);
  });

  it("stacks labels by where they are drawn after keeping them inside the frame", () => {
    // On a 200 px timeline, "B · 150ms" at the right end starts at x 175, clear of
    // "A · 150ms" at the left, but is drawn shifted left over it.
    const many = Array.from({ length: 11 }, (_, i) => ({ relativeTime: `${i}` }));
    const manyImages = many.map(() => ({ width: 100, height: 200 }));
    const edge = [
      { ...marker, label: "A", position: 0, lane: 0 },
      { ...marker, label: "B", position: 10, lane: 0 },
    ];

    expect(measureFilmStripFrame(manyImages, { markers: edge }).height).toBe(460 + 24 + 2 * 36);
  });

  it("draws one frame, its time and where it is on the timeline", () => {
    const { ctx, calls, texts } = recorder();

    paintFilmStripFrame(ctx, frames, images, 2, { markers: [marker] });

    expect(calls.filter((call) => call.op === "drawImage")).toHaveLength(1);
    expect(texts()).toEqual(["200ms", "LCP · 150ms"]);
    // The dot sits at the end of the track for the last frame.
    expect(calls.find((call) => call.op === "arc")?.args[0]).toBe(200 - 24);
  });
});
