import { readFileSync } from "node:fs";
import { USAGE, parseCommand } from "./args";
import { runCompare, runFilmStrip } from "./commands";
import { CliError } from "./errors";

export interface Output {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

const processOutput: Output = {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
};

/**
 * Runs the CLI and returns its exit code: 0 on success, 1 when the work
 * failed, 2 for a mistake in the command line. JSON goes to stdout; messages
 * go to stderr.
 */
export async function main(
  argv: readonly string[],
  output: Output = processOutput,
): Promise<number> {
  try {
    const command = parseCommand(argv);
    switch (command.command) {
      case "help":
        output.stdout(USAGE);
        return 0;
      case "version":
        output.stdout(`${version()}\n`);
        return 0;
      case "film-strip":
      case "compare": {
        const report =
          command.command === "film-strip"
            ? await runFilmStrip(command)
            : await runCompare(command);
        if (command.json) output.stdout(`${JSON.stringify(report, null, 2)}\n`);
        if ("requestedIntervalMs" in report && report.intervalMs !== report.requestedIntervalMs) {
          output.stderr(
            `The rows are too long for ${report.requestedIntervalMs} ms columns, so they use ${report.intervalMs} ms.\n`,
          );
        }
        if (report.image) {
          const { file, width, height } = report.image;
          output.stderr(`Wrote ${file} (${width}×${height})\n`);
        }
        return 0;
      }
    }
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    output.stderr(`trace-convenience: ${error.message}\n`);
    if (error.exitCode === 2) output.stderr("Run trace-convenience --help for usage.\n");
    return error.exitCode;
  }
}

function version(): string {
  const url = new URL("../package.json", import.meta.url);
  try {
    return (JSON.parse(readFileSync(url, "utf8")) as { version: string }).version;
  } catch {
    return "unknown";
  }
}
