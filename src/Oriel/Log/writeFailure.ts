/** Reports a log destination I/O failure as one line on `process.stderr`, so it never crashes the process. */
export function reportLogWriteFailure(path: string, error: Error): void {
  process.stderr.write(`Unable to write log file ${path}: ${error.message}\n`)
}
