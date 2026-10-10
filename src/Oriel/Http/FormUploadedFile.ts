import { FilesystemManager, type UploadedFile } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { FileType, Str } from '@orieljs/support'
import { extensionFromMime } from './mime'

/** Extensions a stored file never takes from the client's claim alone: the formats the bytes are read for, and what a browser renders or runs. */
const NEVER_CLAIMED: ReadonlySet<string> = new Set([
  ...FileType.BINARY_AND_MARKUP_TYPES.flatMap(({ extensions }) => extensions),
  'jpe', 'svgz', 'xhtml', 'xht', 'shtml', 'xsl', 'xslt', 'mht', 'mhtml', 'js', 'mjs',
  'rss', 'atom', 'rdf', 'mathml', 'mml', 'xul',
])

/** A claim is kept only as a plain extension, the same test putFile() applies to the name it writes. */
const PLAIN_EXTENSION = /^[a-z0-9]+$/

/** An uploaded file from a multipart body. store()/storeAs() go through the FilesystemManager. */
export class FormUploadedFile implements UploadedFile {
  readonly clientName: string
  readonly mimeType: string
  readonly size: number

  /**
   * Reads the leading bytes first, so extension(), hashName() and store() name the file by its content. The request
   * builds its uploads this way.
   */
  static async fromFile(file: Blob & { readonly name?: string }): Promise<FormUploadedFile> {
    return new FormUploadedFile(file, FileType.detectFileType(new Uint8Array(await file.slice(0, FileType.SNIFF_BYTES).arrayBuffer())))
  }

  constructor(
    private readonly file: Blob & { readonly name?: string },
    private readonly detected?: FileType.DetectedType,
  ) {
    this.clientName = file.name ?? ''
    this.mimeType = file.type === '' ? 'application/octet-stream' : file.type
    this.size = file.size
  }

  /**
   * Laravel's extension(): the type the bytes show (guessExtension()), when they were read and match a known format.
   * Text and bytes no format matches keep the client's claim (its MIME type, else its file name) when it is a plain
   * extension, unless it names a format the bytes would have shown or one a browser renders or runs: otherwise 'txt'
   * for text, '' for the rest. Unread (built directly), the client's claim when it is a plain extension, else ''.
   */
  extension(): string {
    const claimed = extensionFromMime(this.mimeType) ?? this.clientExtension()
    const detected = this.detected
    if (detected === undefined) return PLAIN_EXTENSION.test(claimed) ? claimed : ''
    if (detected !== FileType.TEXT && detected.extensions.length > 0) return detected.extensions[0]!
    if (PLAIN_EXTENSION.test(claimed) && !NEVER_CLAIMED.has(claimed)) return claimed
    return detected === FileType.TEXT ? 'txt' : ''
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
