import { describe, expect, it } from "vite-plus/test";
import { parseCommand } from "./args";

describe("parseCommand", () => {
  it("reads a film strip with every option", () => {
    expect(
      parseCommand([
        "film-strip",
        "trace.json",
        "--start",
        "mark:tap",
        "--end",
        "lcp",
        "--interval",
        "500",
        "--marker",
        "fcp",
        "--marker",
        "mark:done=Content stable",
        "--no-timestamps",
        "--theme",
        "dark",
        "--height",
        "120",
        "--out",
        "strip.gif",
        "--json",
      ]),
    ).toEqual({
      command: "film-strip",
      trace: "trace.json",
      start: { type: "mark", name: "tap" },
      end: { type: "lcp" },
      intervalMs: 500,
      markers: [
        { source: { type: "fcp" } },
        { source: { type: "mark", name: "done" }, label: "Content stable" },
      ],
      showTimestamps: false,
      theme: "dark",
      frameHeight: 120,
      out: "strip.gif",
      format: "gif",
      json: true,
    });
  });

  it("has defaults like the web app's", () => {
    expect(parseCommand(["film-strip", "t.json", "--json"])).toMatchObject({
      start: { type: "first-screenshot" },
      end: { type: "last-screenshot" },
      intervalMs: 100,
      showTimestamps: true,
      theme: "light",
      frameHeight: 200,
      format: "png",
    });
  });

  it("reads a comparison, labelling rows without a label from their file", () => {
    expect(
      parseCommand([
        "compare",
        "runs/today.json",
        "runs/cached.json.gz",
        "runs/hard.json",
        "--label",
        "Today",
        "--title",
        "Listing → detail",
        "--out",
        "compare.png",
      ]),
    ).toMatchObject({
      command: "compare",
      traces: ["runs/today.json", "runs/cached.json.gz", "runs/hard.json"],
      labels: ["Today", "cached", "hard"],
      title: "Listing → detail",
      frameHeight: 160,
    });
  });

  it.each([
    [[], "help"],
    [["--help"], "help"],
    [["help", "compare"], "help"],
    [["-v"], "version"],
  ])("reads %j as %s", (argv, command) => {
    expect(parseCommand(argv).command).toBe(command);
  });

  it.each([
    [["render", "t.json", "--json"], /Unknown command "render"/],
    [["film-strip", "t.json"], /Nothing to do/],
    [["film-strip", "a.json", "b.json", "--json"], /one trace file/],
    [["film-strip", "t.json", "--json", "--label", "x"], /--label is for compare/],
    [["compare", "a.json", "--json"], /two to four/],
    [["compare", "a", "b", "c", "d", "e", "--json"], /two to four/],
    [["compare", "a", "b", "--json", "--interval", "0"], /above 0/],
    [["compare", "a", "b", "--json", "--no-timestamps"], /one axis/],
    [
      ["compare", "a", "b", "--json", "--label", "1", "--label", "2", "--label", "3"],
      /3 labels for 2/,
    ],
    [["film-strip", "t.json", "--json", "--interval=-5"], /0 or more/],
    [["film-strip", "t.json", "--json", "--start", "lcp"], /Unknown start "lcp"/],
    [["film-strip", "t.json", "--json", "--marker", "cls"], /Unknown marker/],
    [["film-strip", "t.json", "--json", "--theme", "blue"], /light or dark/],
    [["film-strip", "t.json", "--out", "strip.jpg"], /Cannot tell the format/],
    [["film-strip", "t.json", "--json", "--height", "5"], /from 20 to 2000/],
    [["film-strip", "t.json", "--json", "--bogus"], /Unknown option/],
  ])("rejects %j", (argv, message) => {
    expect(() => parseCommand(argv)).toThrow(message);
  });
});
