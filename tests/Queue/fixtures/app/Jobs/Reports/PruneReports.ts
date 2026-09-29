export class PruneReports {
  handle() {
    ;((globalThis as { __orielQueueFixture?: string[] }).__orielQueueFixture ??= []).push('pruned')
  }
}

export class NotAJobHelper {}
