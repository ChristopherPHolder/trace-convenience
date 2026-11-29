import { paletteSamples } from "./gif";

describe("paletteSamples", () => {
  it("uses every frame of a short GIF", () => {
    expect(paletteSamples(3)).toEqual([0, 1, 2]);
  });

  it("spreads 16 frames across a long GIF, with the first and last", () => {
    const samples = paletteSamples(601);

    expect(samples).toHaveLength(16);
    expect(samples[0]).toBe(0);
    expect(samples.at(-1)).toBe(600);
    expect(samples[1]).toBe(40);
  });
});
