const seen = ((globalThis as { __orielSameName?: string[] }).__orielSameName ??= [])

/** A job carrying an object, so the worker has to restore that object's class. */
export class Carry {
  constructor(public carried: { kind: string; orderId: number }) {}
  handle() {
    seen.push(`${this.carried.constructor.name} ${this.carried.kind} ${this.carried.orderId}`)
  }
}
