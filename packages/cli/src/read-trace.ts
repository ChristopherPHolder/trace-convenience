import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { CliError } from "./errors";

/**
 * Reads a trace file as decoded JSON. Gzipped traces (`.json.gz`) are
 * recognised by their first bytes, whatever their name. A trace saved as a
 * bare array of events is wrapped as `{ traceEvents }`.
 */
export async function readTrace(path: string): Promise<unknown> {
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    throw new CliError(`Cannot read ${path}: ${messageOf(error)}`);
  }

  let text: string;
  try {
    text = (isGzip(bytes) ? gunzipSync(bytes) : bytes).toString("utf8");
  } catch (error) {
    throw new CliError(`Cannot unzip ${path}: ${messageOf(error)}`);
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CliError(`${path} is not valid JSON.`);
  }
  return Array.isArray(json) ? { traceEvents: json } : json;
}

function isGzip(bytes: Buffer): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
