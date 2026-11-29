/** A failure to report to the user as a message, with the exit code to end with. */
export class CliError extends Error {
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}

/** A mistake in the command line. Exits with 2, as usage errors do. */
export class UsageError extends CliError {
  constructor(message: string) {
    super(message, 2);
  }
}
