/** An uploaded file for rule tests: the client's name and MIME type, a size, and the bytes (zeros unless given). */
export class FakeUploadedFile {
  /** How many times the rules read the bytes. */
  reads = 0

  constructor(
    readonly clientName: string,
    readonly mimeType: string,
    readonly size: number,
    private readonly bytes: Uint8Array = new Uint8Array(size),
  ) {}

  extension(): string {
    return this.clientName.split('.').pop() ?? ''
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    this.reads++
    return this.bytes.slice().buffer
  }

  async store(): Promise<string> {
    return `stored/${this.clientName}`
  }

  async storeAs(): Promise<string> {
    return `stored/${this.clientName}`
  }
}
