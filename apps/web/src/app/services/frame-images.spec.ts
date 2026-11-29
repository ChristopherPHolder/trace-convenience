import { loadFrameImages } from "./frame-images";

describe("loadFrameImages", () => {
  it("decodes a screenshot repeated across frames once", async () => {
    const created: { src: string; onload?: () => void }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        onload?: () => void;
        set src(value: string) {
          created.push(this as never);
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    const frame = (data: string) => ({
      data,
      format: "jpeg" as const,
      timestamp: 0,
      relativeTime: "0ms",
    });

    const images = await loadFrameImages([frame("a"), frame("a"), frame("b"), frame("a")]);

    expect(created).toHaveLength(2);
    expect(images[0]).toBe(images[1]);
    expect(images[0]).toBe(images[3]);
    expect(images[2]).not.toBe(images[0]);
    vi.unstubAllGlobals();
  });
});
