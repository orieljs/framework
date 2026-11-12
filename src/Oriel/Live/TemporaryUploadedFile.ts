import { ConfigRepository, FilesystemManager, UrlGenerator, type Filesystem, type UploadedFile } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { FileNotPreviewableError, LiveError, UploadAlreadyStoredError } from './errors'

/**
 * Livewire's `temporary_file_upload` settings, read from config `live.temporary_file_upload.*` (each one falls back on
 * its own): the disk (the default filesystem disk), the directory on it, the rules every upload must pass, the upload
 * route's middleware, the types a preview is served for, how long an upload URL lasts (minutes), and whether a finished
 * upload removes the temporary files older than a day.
 */
export const TEMPORARY_UPLOAD_DEFAULTS = {
  disk: null as string | null,
  directory: 'live-tmp',
  rules: ['required', 'file', 'max:12288'] as string | string[],
  middleware: 'throttle:60,1' as string | string[],
  preview_mimes: ['png', 'gif', 'bmp', 'svg', 'wav', 'mp4', 'mov', 'avi', 'wmv', 'mp3', 'm4a', 'jpg', 'jpeg', 'mpga', 'webp', 'wma'],
  max_upload_time: 5,
  cleanup: true,
}

type UploadSettings = typeof TEMPORARY_UPLOAD_DEFAULTS

function container() {
  const current = currentContainer()
  if (current === undefined) throw new LiveError('Live uploads need the application: use them inside a request, a command or a test.')
  return current
}

/** One `live.temporary_file_upload` setting; null or a missing key gives Livewire's default. */
export function uploadSetting<K extends keyof UploadSettings>(name: K): UploadSettings[K] {
  const config = container().bound(ConfigRepository) ? container().make(ConfigRepository) : undefined
  return config?.get<UploadSettings[K] | null>(`live.temporary_file_upload.${name}`, null) ?? TEMPORARY_UPLOAD_DEFAULTS[name]
}

/** The disk temporary uploads live on (the default disk unless `live.temporary_file_upload.disk` names one). */
export function temporaryDisk(): Filesystem {
  return container().make(FilesystemManager).disk(uploadSetting('disk') ?? undefined)
}

/** The directory on that disk, without leading or trailing slashes. */
export function temporaryDirectory(): string {
  return uploadSetting('directory').replace(/^\/+|\/+$/g, '')
}

/** What a temporary upload is: its stored name on the temporary disk and what the browser sent (signed with it). */
export interface TemporaryFileData {
  /** A random 40-character name with the extension its bytes showed: `live-tmp/<filename>` on the temporary disk. */
  filename: string
  /** The name the browser gave the file. */
  name: string
  size: number
  /** The MIME type the browser claimed. */
  type: string
  /** The extension of the upload's own type (its bytes, else a plain claimed extension), or ''. */
  extension: string
}

const FILENAME = /^[A-Za-z0-9]{40}(?:\.[a-z0-9]+)?$/

/** Whether `value` is the data of a temporary upload whose stored name can't leave the temporary directory. */
export function isTemporaryFileData(value: unknown): value is TemporaryFileData {
  if (typeof value !== 'object' || value === null) return false
  const data = value as Record<string, unknown>
  return (
    typeof data.filename === 'string' &&
    FILENAME.test(data.filename) &&
    typeof data.name === 'string' &&
    typeof data.size === 'number' &&
    Number.isSafeInteger(data.size) &&
    data.size >= 0 &&
    typeof data.type === 'string' &&
    typeof data.extension === 'string' &&
    /^[a-z0-9]*$/.test(data.extension)
  )
}

const HOUR = 3600_000

/**
 * Livewire's TemporaryUploadedFile: a file the browser uploaded to the temporary directory before an action stores
 * it. A WithFileUploads component's property holds one (or an array of them) once `o:model` on a file input has
 * uploaded it: validate it like any upload (`'photo' => 'image|max:1024'`), preview it with `temporaryUrl()`, then
 * `store()` it. It travels in the component's snapshot as its data, signed with the rest.
 */
export class TemporaryUploadedFile implements UploadedFile {
  readonly filename: string
  readonly clientName: string
  readonly mimeType: string
  readonly size: number
  readonly #extension: string
  /** Where store() put it, once it has. */
  #storedAt: string | undefined

  constructor(data: TemporaryFileData) {
    if (!isTemporaryFileData(data)) throw new LiveError('A temporary upload needs a stored name, a name, a size, a type and an extension.')
    this.filename = data.filename
    this.clientName = data.name
    this.mimeType = data.type
    this.size = data.size
    this.#extension = data.extension
  }

  /** What the snapshot carries. */
  toData(): TemporaryFileData {
    return { filename: this.filename, name: this.clientName, size: this.size, type: this.mimeType, extension: this.#extension }
  }

  /** The file's path on the temporary disk. */
  get path(): string {
    const directory = temporaryDirectory()
    return directory === '' ? this.filename : `${directory}/${this.filename}`
  }

  /** The extension of the upload's own type, as FormUploadedFile's extension(): what putFile() names a stored copy by. */
  extension(): string {
    return this.#extension
  }

  /** The extension of the name the browser gave the file, lower-cased ('' without one). */
  clientExtension(): string {
    const dot = this.clientName.lastIndexOf('.')
    return dot === -1 ? '' : this.clientName.slice(dot + 1).toLowerCase()
  }

  /** A random 40-character name with extension(), as FormUploadedFile's. */
  hashName(): string {
    const extension = this.extension()
    return extension === '' ? Str.random(40) : `${Str.random(40)}.${extension}`
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    const bytes = await temporaryDisk().getBytes(this.path)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(await temporaryDisk().getBytes(this.path))
  }

  /** The file's bytes from the temporary disk, opened on the first read. */
  stream(): ReadableStream<Uint8Array> {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        reader ??= (await temporaryDisk().readStream(this.path)).getReader()
        const { done, value } = await reader.read()
        if (done) controller.close()
        else controller.enqueue(value)
      },
      cancel: async (reason) => {
        await reader?.cancel(reason)
      },
    })
  }

  /**
   * Moves the file under a random name to `directory`, on `disk` (by default the temporary disk, as Livewire's), so no
   * temporary copy is left behind: on a public disk it could be fetched at its address. An upload stores once.
   */
  store(directory: string, disk?: string): Promise<string> {
    return this.storeAs(directory, this.hashName(), disk)
  }

  /** store(), under the name you give it. */
  async storeAs(directory: string, name: string, disk?: string): Promise<string> {
    if (this.#storedAt !== undefined) throw new UploadAlreadyStoredError(this.#storedAt)
    const target = container().make(FilesystemManager).disk(disk ?? uploadSetting('disk') ?? undefined)
    const temporary = temporaryDisk()
    let path: string
    if (target === temporary) {
      const folder = directory.replace(/^\/+|\/+$/g, '')
      path = folder === '' ? name : `${folder}/${name}`
      await target.move(this.path, path)
    } else {
      path = await target.putFileAs(directory, this, name)
      await temporary.delete(this.path)
    }
    this.#storedAt = path
    return path
  }

  exists(): Promise<boolean> {
    return temporaryDisk().exists(this.path)
  }

  /** Removes the temporary file, if it hasn't been stored. */
  delete(): Promise<boolean> {
    return temporaryDisk().delete(this.path)
  }

  /** Whether temporaryUrl() serves this file: its type is in `live.temporary_file_upload.preview_mimes`. */
  isPreviewable(): boolean {
    return uploadSetting('preview_mimes').includes(this.#extension)
  }

  /**
   * A signed link to the file for `<img src>` or `<video src>` before it is stored. It lasts until the end of the hour
   * at least 30 minutes away (Livewire's), so a re-render keeps the same link and the browser doesn't reload it.
   */
  temporaryUrl(): string {
    if (this.#storedAt !== undefined) throw new UploadAlreadyStoredError(this.#storedAt)
    if (!this.isPreviewable()) throw new FileNotPreviewableError(this.#extension)
    const expires = new Date((Math.floor((Date.now() + 30 * 60_000) / HOUR) + 1) * HOUR - 1000)
    return container().make(UrlGenerator).temporarySignedRoute('live.preview-file', expires, { filename: this.filename }, false)
  }
}
