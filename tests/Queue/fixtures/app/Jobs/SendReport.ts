const ran = ((globalThis as { __orielQueueFixture?: string[] }).__orielQueueFixture ??= [])

export const NOT_A_JOB = 'ignored'

export class SendReport {
  constructor(public id: number) {}
  handle() {
    ran.push(`report ${this.id}`)
  }
}
