import { FilesystemManager, type UploadedFile } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { extensionFromMime } from './mime'

/** An uploaded file from a multipart body. store()/storeAs() go through the FilesystemManager. */
export class FormUploadedFile implements UploadedFile {
  readonly clientName: string
  readonly mimeType: string
  readonly size: number

  constructor(private readonly file: Blob & { readonly name?: string }) {
    this.clientName = file.name ?? ''
    this.mimeType = file.type === '' ? 'application/octet-stream' : file.type
    this.size = file.size
  }

  /** Guessed from the MIME type, falling back to the client's extension (Laravel's extension()). */
  extension(): string {
    return extensionFromMime(this.mimeType) ?? this.clientExtension()
  }

  clientExtension(): string {
    const dot = this.clientName.lastIndexOf('.')
    return dot === -1 ? '' : this.clientName.slice(dot + 1).toLowerCase()
  }

  /** A random 40-character name with the guessed extension. */
  hashName(): string {
    const extension = this.extension()
    return extension === '' ? Str.random(40) : `${Str.random(40)}.${extension}`
  }

  arrayBuffer(): Promise<ArrayBuffer> {
    return this.file.arrayBuffer()
  }

  text(): Promise<string> {
    return this.file.text()
  }

  stream(): ReadableStream<Uint8Array> {
    return this.file.stream() as ReadableStream<Uint8Array>
  }

  store(directory: string, disk?: string): Promise<string> {
    return inject(FilesystemManager).disk(disk).putFile(directory, this)
  }

  storeAs(directory: string, name: string, disk?: string): Promise<string> {
    return inject(FilesystemManager).disk(disk).putFileAs(directory, this, name)
  }
}
