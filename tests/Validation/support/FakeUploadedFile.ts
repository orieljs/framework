export class FakeUploadedFile {
  constructor(
    readonly clientName: string,
    readonly mimeType: string,
    readonly size: number,
  ) {}

  extension(): string {
    return this.clientName.split('.').pop() ?? ''
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return new ArrayBuffer(this.size)
  }

  async store(): Promise<string> {
    return `stored/${this.clientName}`
  }

  async storeAs(): Promise<string> {
    return `stored/${this.clientName}`
  }
}
