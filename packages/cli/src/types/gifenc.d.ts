declare module "gifenc" {
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: { palette: number[][]; delay: number },
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  };

  export function quantize(
    data: Uint8ClampedArray,
    maxColors: number,
    options?: { format?: "rgb444" | "rgb565" },
  ): number[][];

  export function applyPalette(data: Uint8ClampedArray, palette: number[][]): Uint8Array;

  /** gifenc is CommonJS; Node exposes it as the default export. */
  const gifenc: {
    GIFEncoder: typeof GIFEncoder;
    quantize: typeof quantize;
    applyPalette: typeof applyPalette;
  };
  export default gifenc;
}
