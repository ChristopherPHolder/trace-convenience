import { createCanvas, loadImage } from "@napi-rs/canvas";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { main } from "./main";

const START = 5_000_000;

/** A 40×60 PNG of one colour, as base64, like a screenshot in a trace. */
async function screenshot(color: string): Promise<string> {
  const canvas = createCanvas(40, 60);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 40, 60);
  return Buffer.from(await canvas.encode("png")).toString("base64");
}

/** A trace with a screenshot at each time (ms) and a `done` mark. */
async function trace(timesMs: number[], doneMs: number): Promise<object> {
  const colors = ["#ffffff", "#dddddd", "#888888", "#222222"];
  return {
    traceEvents: [
      ...(await Promise.all(
        timesMs.map(async (ms, i) => ({
          name: "Screenshot",
          cat: "disabled-by-default-devtools.screenshot",
          ts: START + ms * 1000,
          args: { snapshot: await screenshot(colors[i % colors.length]) },
        })),
      )),
      {
        name: "done",
        cat: "blink.user_timing",
        ph: "I",
        ts: START + doneMs * 1000,
        args: { data: { callTime: START + doneMs * 1000 } },
      },
    ],
  };
}

describe("main", () => {
  let dir: string;
  let today: string;
  let cached: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "trace-convenience-cli-"));
    today = join(dir, "today.json");
    cached = join(dir, "cached.json.gz");
    writeFileSync(today, JSON.stringify(await trace([0, 200, 400, 600], 450)));
    writeFileSync(cached, gzipSync(JSON.stringify(await trace([0, 100, 300], 180))));
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  async function run(...argv: string[]) {
    let stdout = "";
    let stderr = "";
    const code = await main(argv, {
      stdout: (text) => (stdout += text),
      stderr: (text) => (stderr += text),
    });
    return { code, stdout, stderr, json: () => JSON.parse(stdout) as Record<string, any> };
  }

  it("prints the frame times and resolved events of a film strip", async () => {
    const { code, json } = await run(
      "film-strip",
      today,
      "--end",
      "mark:done",
      "--interval",
      "200",
      "--marker",
      "300ms=Half",
      "--json",
    );

    expect(code).toBe(0);
    expect(json()).toMatchObject({
      screenshots: 4,
      start: { anchor: "first-screenshot", timeMs: 0 },
      end: { anchor: "mark:done", timeMs: 450 },
      durationMs: 450,
      intervalMs: 200,
      frames: [
        { timeMs: 0, screenshotMs: 0 },
        { timeMs: 200, screenshotMs: 200 },
        { timeMs: 400, screenshotMs: 400 },
        { timeMs: 600, screenshotMs: 600 },
      ],
      markers: [{ label: "Half", timeMs: 300 }],
      events: { marks: [{ name: "done", timeMs: 450 }], navigationStart: null },
    });
  });

  it("writes a film strip PNG and GIF", async () => {
    const png = join(dir, "strip.png");
    const gif = join(dir, "strip.gif");

    const still = await run("film-strip", today, "--interval", "0", "--height", "60", "--out", png);
    const moving = await run("film-strip", today, "--interval", "0", "--out", gif);

    expect(still).toMatchObject({ code: 0, stdout: "" });
    expect(still.stderr).toMatch(/Wrote .*strip\.png \(210×110\)/);
    const image = await loadImage(readFileSync(png));
    expect([image.width, image.height]).toEqual([210, 110]);
    expect(readFileSync(gif).subarray(0, 6).toString()).toBe("GIF89a");
    expect(moving.code).toBe(0);
  });

  it("compares traces, gzipped or not, and reports each row", async () => {
    const out = join(dir, "compare.png");

    const { code, json } = await run(
      "compare",
      today,
      cached,
      "--label",
      "Today",
      "--end",
      "mark:done",
      "--interval",
      "100",
      "--title",
      "Today vs cached",
      "--theme",
      "dark",
      "--out",
      out,
      "--json",
    );

    expect(code).toBe(0);
    const report = json();
    expect(report["columns"]).toBe(6);
    expect(
      report["rows"].map((row: Record<string, unknown>) => [
        row["label"],
        row["value"],
        row["verdict"],
      ]),
    ).toEqual([
      ["Today", "done 450ms", "bad"],
      ["cached", "done 180ms", "good"],
    ]);
    expect(report["image"]).toMatchObject({ format: "png" });
    expect((await loadImage(readFileSync(out))).width).toBe(report["image"].width);
  });

  it("writes a comparison GIF", async () => {
    const out = join(dir, "compare.gif");

    const { code } = await run("compare", today, cached, "--interval", "200", "--out", out);

    expect(code).toBe(0);
    expect(readFileSync(out).subarray(0, 6).toString()).toBe("GIF89a");
  });

  it("makes a strip of a trace with one screenshot", async () => {
    const single = join(dir, "single.json");
    writeFileSync(single, JSON.stringify(await trace([0], 0)));

    const strip = await run("film-strip", single, "--json", "--out", join(dir, "single.png"));
    const compare = await run("compare", single, today, "--json");

    expect(strip.code).toBe(0);
    expect(strip.json()).toMatchObject({ durationMs: 0, frames: [{ timeMs: 0 }] });
    expect(compare.code).toBe(0);
  });

  it("suggests an interval when a comparison is too long for one PNG", async () => {
    const long = join(dir, "long.json");
    writeFileSync(long, JSON.stringify(await trace([0, 600_000], 0)));

    const { code, stderr } = await run(
      "compare",
      long,
      today,
      "--interval",
      "50",
      "--out",
      join(dir, "long.png"),
    );

    expect(code).toBe(1);
    expect(stderr).toMatch(/too many for one image\. Use an interval of \d+ ms or more/);
  });

  it("fails rather than cut a strip short at the frame cap, suggesting an interval", async () => {
    const long = join(dir, "long-strip.json");
    writeFileSync(long, JSON.stringify(await trace([0, 600_000], 0)));

    const { code, stderr } = await run("film-strip", long, "--json");

    expect(code).toBe(1);
    expect(stderr).toMatch(
      /needs 6001 frames at 100 ms; it can have at most 5000\. Use --interval 200 or more/,
    );
  });

  it("fails when a trace lacks the start, saying what it has", async () => {
    const { code, stderr } = await run(
      "film-strip",
      today,
      "--start",
      "navigation-start",
      "--json",
    );

    expect(code).toBe(1);
    expect(stderr).toMatch(/has no navigation start\. It can start at first-screenshot, mark:done/);
  });

  it("fails on a file that is not a trace", async () => {
    const notes = join(dir, "notes.json");
    writeFileSync(notes, "{ nope");

    expect((await run("film-strip", notes, "--json")).stderr).toMatch(/not valid JSON/);
    expect((await run("film-strip", join(dir, "missing.json"), "--json")).code).toBe(1);
  });

  it("exits with 2 and a hint on a usage error", async () => {
    const { code, stderr } = await run("film-strip", today);

    expect(code).toBe(2);
    expect(stderr).toMatch(/Nothing to do[\s\S]*--help/);
  });

  it("prints the usage", async () => {
    const { code, stdout } = await run("--help");

    expect(code).toBe(0);
    expect(stdout).toMatch(/trace-convenience compare <a\.json> <b\.json>/);
  });
});
