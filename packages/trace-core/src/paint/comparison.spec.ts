import { describe, expect, it } from "vite-plus/test";
import { layoutComparison } from "../comparison";
import { NO_MOMENTS } from "../moments";
import type { PaintContext, PaintImage } from "./canvas";
import {
  MAX_PAINT_AREA,
  MAX_PAINT_SIDE,
  measureComparison,
  measureComparisonFrame,
  paintComparison,
  paintComparisonFrame,
} from "./comparison";

const shots = (...ms: number[]) =>
  ms.map((t, i) => ({ timestamp: t * 1000, data: `f${i}`, format: "jpeg" as const }));

const layout = layoutComparison(
  [
    { label: "Today", trace: { screenshots: shots(0, 400, 800), moments: NO_MOMENTS } },
    { label: "Cached", trace: { screenshots: shots(0, 300), moments: NO_MOMENTS } },
  ],
  { intervalMs: 200 },
);

interface Image extends PaintImage {
  name: string;
}

/** A portrait screenshot, as most phone traces have. */
const image = (name: string): Image => ({ name, width: 90, height: 160 });
const images = layout.rows.map((row, r) => row.frames.map((_, i) => image(`${r}:${i}`)));

/** Records what a painter draws. */
function recorder() {
  const calls: { op: string; args: unknown[]; fillStyle?: unknown }[] = [];
  const ctx: PaintContext<Image> = {
    fillStyle: "",
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: (...args) => calls.push({ op: "fillRect", args, fillStyle: ctx.fillStyle }),
    fillText: (...args) => calls.push({ op: "fillText", args, fillStyle: ctx.fillStyle }),
    measureText: (text) => ({ width: text.length * 8 }),
    drawImage: (...args) => calls.push({ op: "drawImage", args }),
    beginPath: () => {},
    arc: () => {},
    fill: () => {},
  };
  const texts = () => calls.filter((call) => call.op === "fillText").map((call) => call.args[0]);
  const drawn = () =>
    calls.filter((call) => call.op === "drawImage").map((call) => (call.args[0] as Image).name);
  return { ctx, calls, texts, drawn };
}

describe("paintComparison", () => {
  it("measures a column per frame and a band per row", () => {
    // 5 columns of 90 px cells at 160 px tall, 4 px apart, 24 px of padding.
    expect(measureComparison(layout, images)).toEqual({
      width: 24 * 2 + 5 * 90 + 4 * 4,
      height: 24 * 2 + 2 * (30 + 160) + 18 + 36,
    });
    expect(measureComparison(layout, images, { title: "Checkout" }).height).toBe(
      24 * 2 + 44 + 2 * (30 + 160) + 18 + 36,
    );
  });

  it("shrinks the frames of a long comparison to fit a canvas", () => {
    // 201 portrait columns at 160 px tall would be about 18,900 px wide.
    const long = layoutComparison(
      [{ label: "Long", trace: { screenshots: shots(0, 20_000), moments: NO_MOMENTS } }],
      { intervalMs: 100 },
    );
    const portrait = long.rows.map((row) => row.frames.map(() => image("x")));

    const size = measureComparison(long, portrait);

    expect(long.columns).toBe(201);
    expect(size.width).toBeLessThanOrEqual(MAX_PAINT_SIDE);
    expect(size.width).toBeGreaterThan(MAX_PAINT_SIDE - 200);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_PAINT_AREA);
  });

  it("suggests an interval when a comparison is too long even with small frames", () => {
    // 60 s of 16:9 frames at 100 ms: 601 columns; at the 40 px floor about 217 fit.
    const long = layoutComparison(
      [{ label: "Long", trace: { screenshots: shots(0, 60_000), moments: NO_MOMENTS } }],
      { intervalMs: 100 },
    );
    const wide = long.rows.map((row) => row.frames.map(() => ({ width: 160, height: 90 })));

    expect(() => measureComparison(long, wide)).toThrow(
      /601 columns, too many for one image\. Use an interval of 500 ms or more/,
    );
  });

  it("is wide enough for a long title", () => {
    const title = "Listing → detail page, mid-tier phone, 4× CPU, Slow 4G, cold cache";
    expect(measureComparison(layout, images, { title }).width).toBeGreaterThan(
      48 + title.length * 12,
    );
  });

  it("draws the title, each row's heading and value, every frame and the axis", () => {
    const { ctx, texts, drawn } = recorder();

    paintComparison(ctx, layout, images, { title: "Checkout, Slow 4G" });

    expect(texts()).toEqual([
      "Checkout, Slow 4G",
      "Today",
      "last frame 800ms",
      "Cached",
      "last frame 300ms",
      "0ms",
      "200ms",
      "400ms",
      "600ms",
      "800ms",
    ]);
    expect(drawn()).toEqual(["0:0", "0:1", "0:2", "0:3", "0:4", "1:0", "1:1", "1:2"]);
  });

  it("colours the background and values by theme and verdict", () => {
    const { ctx, calls } = recorder();

    paintComparison(ctx, layout, images, { theme: "dark" });

    expect(calls[0]).toMatchObject({ op: "fillRect", fillStyle: "#0d121c" });
    const value = (text: string) => calls.find((call) => call.args[0] === text)?.fillStyle;
    expect(value("last frame 800ms")).toBe("#f87171");
    expect(value("last frame 300ms")).toBe("#4ade80");
  });

  it("draws each row's end line at its exact time between the column centres", () => {
    const { ctx, calls } = recorder();

    paintComparison(ctx, layout, images);

    // Cached ends at 300 ms: column 1.5, between the centres of columns 1 and 2.
    const center = (column: number) => 24 + 45 + column * 94;
    const endLines = calls.filter(
      (call) => call.op === "fillRect" && call.args[2] === 3 && call.args[3] === 172,
    );
    expect(endLines.map((call) => call.args[0])).toEqual([center(4) - 1.5, center(1.5) - 1.5]);
  });
});

describe("paintComparisonFrame", () => {
  it("measures the rows side by side, twice as tall, wide enough for their text", () => {
    // Portrait panels are 180 px, but "last frame 800ms" at 20 px needs about 219.
    expect(measureComparisonFrame(layout, images)).toEqual({
      width: 24 * 2 + 2 * 219 + 16,
      height: 24 * 2 + 34 + 320 + 36 + 52,
    });
    const wide = layout.rows.map((row) => row.frames.map(() => ({ width: 160, height: 90 })));
    expect(measureComparisonFrame(layout, wide).width).toBe(24 * 2 + 2 * 569 + 16);
  });

  it("plays the rows on one clock and holds a row that has ended", () => {
    const { ctx, drawn, texts } = recorder();

    paintComparisonFrame(ctx, layout, images, 3);

    expect(drawn()).toEqual(["0:3", "1:2"]);
    expect(texts()).toEqual(["Today", "last frame 800ms", "Cached", "last frame 300ms", "600ms"]);
  });

  it("shows a row's value in its colour once it has ended", () => {
    const colorOf = (column: number, text: string) => {
      const { ctx, calls } = recorder();
      paintComparisonFrame(ctx, layout, images, column);
      return calls.find((call) => call.args[0] === text)?.fillStyle;
    };

    expect(colorOf(1, "last frame 300ms")).toBe("#6b7280");
    expect(colorOf(2, "last frame 300ms")).toBe("#15803d");
  });
});
