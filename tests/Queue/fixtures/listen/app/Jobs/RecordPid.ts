import { appendFileSync } from 'node:fs'

/** Writes the id of the process that ran it, so a test can tell the processes apart. */
export class RecordPid {
  constructor(readonly label: string) {}

  handle(): void {
    appendFileSync(String(process.env.LISTEN_PIDS), `${this.label} ${process.pid}\n`)
  }
}
