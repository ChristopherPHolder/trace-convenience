/** Why a file could not be read as a trace. The message is shown to the user. */
export class TraceFileError extends Error {}

/** Reads a dropped or picked file as decoded trace JSON. Rejects with a `TraceFileError`. */
export async function readTraceFile(file: File): Promise<unknown> {
  if (!file.name.toLowerCase().endsWith(".json")) {
    throw new TraceFileError("Only JSON files are accepted");
  }
  let text: string;
  try {
    text = await readAsText(file);
  } catch {
    throw new TraceFileError("Failed to read file");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new TraceFileError("Invalid JSON format");
  }
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
