import { ConfigRepository, Encrypter, UrlGenerator, ValidationFactory, type HttpRequest, type UploadedFile } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { FileType, Str } from '@orieljs/support'
import { signValue, verifiedValue } from './checksum'
import { CorruptComponentPayloadError, InvalidUploadSignatureError, TemporaryFileNotFoundError } from './errors'
import { isTemporaryFileData, temporaryDirectory, temporaryDisk, TemporaryUploadedFile, uploadSetting } from './TemporaryUploadedFile'

/** Where the browser POSTs a WithFileUploads component's files (Livewire's /livewire/upload-file), named live.upload-file. */
export const UPLOAD_URI = '/oriel/live/upload-file'
/** Where temporaryUrl() links lead (Livewire's /livewire/preview-file/{filename}), named live.preview-file. */
export const PREVIEW_URI = '/oriel/live/preview-file'

/** The purpose a temporary upload's reference is signed for. */
const REFERENCE = 'live.upload'
const DAY = 24 * 3600_000

/** The types previews are served as, by extension (the default preview_mimes; anything else is a download). */
const PREVIEW_TYPES: Record<string, string> = {
  png: 'image/png',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  mpga: 'audio/mpeg',
  m4a: 'audio/mp4',
  wma: 'audio/x-ms-wma',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
}

const key = () => inject(Encrypter).getKey()

/** The signed reference the upload route answers for a stored file; _finishUpload() takes it back. */
export function temporaryFileReference(file: TemporaryUploadedFile): string {
  return signValue(key(), REFERENCE, file.toData())
}

/**
 * The temporary upload a reference names. Only references this app signed are accepted (a 403 otherwise), so a
 * browser can't point a component at another file of the disk.
 */
export function temporaryFileFromReference(reference: unknown, component?: string): TemporaryUploadedFile {
  const data = verifiedValue(key(), REFERENCE, reference)
  if (!isTemporaryFileData(data)) throw new CorruptComponentPayloadError(component)
  return new TemporaryUploadedFile(data)
}

/** The rules every uploaded file must pass before it is stored (`live.temporary_file_upload.rules`). */
export function uploadRules(): string[] {
  const rules = uploadSetting('rules')
  return Array.isArray(rules) ? [...rules] : rules.split('|')
}

/** The upload route's middleware: `web` first (sessions, CSRF), then `live.temporary_file_upload.middleware`. */
export function uploadMiddleware(): string[] {
  const configured = [uploadSetting('middleware')].flat()
  return configured.includes('web') ? configured : ['web', ...configured]
}

/** Stores each upload in the temporary directory under a random name with the extension its bytes showed. */
export async function storeTemporaryFiles(files: readonly UploadedFile[]): Promise<TemporaryUploadedFile[]> {
  const disk = temporaryDisk()
  const directory = temporaryDirectory()
  return Promise.all(
    files.map(async (file) => {
      const extension = file.extension()
      const filename = extension === '' ? Str.random(40) : `${Str.random(40)}.${extension}`
      await disk.putFileAs(directory, file, filename)
      return new TemporaryUploadedFile({ filename, name: file.clientName, size: file.size, type: file.mimeType, extension })
    }),
  )
}

/**
 * A File (a test's FakeFile, a Blob) as the upload the route would have received: its extension is the type its
 * bytes show, else its name's plain extension, as a request upload's is.
 */
export async function uploadedFileFrom(file: Blob & { readonly name?: string }): Promise<UploadedFile> {
  const detected = FileType.detectFileType(new Uint8Array(await file.slice(0, FileType.SNIFF_BYTES).arrayBuffer()))
  const name = file.name ?? ''
  const claimed = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : ''
  const recognised = new Set(FileType.BINARY_AND_MARKUP_TYPES.flatMap(({ extensions }) => extensions))
  const extension =
    detected !== FileType.TEXT && detected.extensions.length > 0
      ? detected.extensions[0]!
      : /^[a-z0-9]+$/.test(claimed) && !recognised.has(claimed)
        ? claimed
        : detected === FileType.TEXT
          ? 'txt'
          : ''
  return {
    clientName: name,
    mimeType: file.type === '' ? 'application/octet-stream' : file.type,
    size: file.size,
    extension: () => extension,
    clientExtension: () => claimed,
    hashName: () => (extension === '' ? Str.random(40) : `${Str.random(40)}.${extension}`),
    arrayBuffer: () => file.arrayBuffer(),
    text: () => file.text(),
    stream: () => file.stream() as ReadableStream<Uint8Array>,
    store: () => Promise.reject(new Error('Store the temporary upload instead.')),
    storeAs: () => Promise.reject(new Error('Store the temporary upload instead.')),
  }
}

/** The files of an upload request: `files[]`, as an array whatever the form encoding made of it. */
function filesOf(request: HttpRequest): unknown[] {
  const files = request.all().files
  if (files === undefined || files === null) return []
  if (Array.isArray(files)) return files
  return typeof files === 'object' && Object.getPrototypeOf(files) === Object.prototype ? Object.values(files) : [files]
}

/**
 * POST /oriel/live/upload-file (Livewire's FileUploadController): a URL _startUpload() signed, then every file checked
 * against the upload rules (a 422 with `files.N` errors) and stored in the temporary directory. Answers
 * `{ paths: [reference, …] }`, in the order of the files.
 */
export async function handleUpload(request: HttpRequest): Promise<{ paths: string[] }> {
  if (!inject(UrlGenerator).hasValidSignature(request, false)) throw new InvalidUploadSignatureError()
  const files = filesOf(request)
  await inject(ValidationFactory).make({ files }, { 'files.*': uploadRules() }).validated()
  const stored = await storeTemporaryFiles(files as UploadedFile[])
  return { paths: stored.map(temporaryFileReference) }
}

/**
 * GET /oriel/live/preview-file/{filename} (Livewire's FilePreviewController): a temporaryUrl() link, the file served
 * as an attachment in a sandbox (an image or a video still shows in the page; opened on its own, nothing in it runs).
 */
export async function handlePreview(request: HttpRequest, filename: string): Promise<Response> {
  if (!inject(UrlGenerator).hasValidSignature(request, false)) throw new InvalidUploadSignatureError()
  const data = { filename, name: '', size: 0, type: '', extension: filename.includes('.') ? filename.slice(filename.lastIndexOf('.') + 1) : '' }
  if (!isTemporaryFileData(data)) throw new TemporaryFileNotFoundError(filename)
  const file = new TemporaryUploadedFile(data)
  const disk = temporaryDisk()
  if (!(await disk.exists(file.path))) throw new TemporaryFileNotFoundError(filename)
  const bytes = await disk.getBytes(file.path)
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    headers: {
      'Content-Type': PREVIEW_TYPES[data.extension] ?? 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Security-Policy': "sandbox; default-src 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    },
  })
}

/**
 * Removes the temporary uploads older than a day (Livewire's cleanupOldUploads(), run by each finished upload). Not on
 * an S3 disk, where listing the directory on every upload is slow: give the bucket a lifecycle rule for it instead.
 */
export async function cleanupOldUploads(): Promise<void> {
  if (uploadSetting('cleanup') === false) return
  const config = inject(ConfigRepository)
  const disk = uploadSetting('disk') ?? config.get<string>('filesystems.default', 'local')
  if (config.get<string | undefined>(`filesystems.disks.${disk}.driver`, undefined) === 's3') return
  const storage = temporaryDisk()
  const cutoff = Date.now() - DAY
  for (const path of await storage.files(temporaryDirectory())) {
    try {
      if ((await storage.lastModified(path)).getTime() < cutoff) await storage.delete(path)
    } catch {
      // Another request removed it meanwhile.
    }
  }
}
