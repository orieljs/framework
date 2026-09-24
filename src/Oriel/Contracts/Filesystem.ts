import { token } from './Container'
import type { UploadedFile } from './Http'

export interface PutOptions {
  visibility?: 'public' | 'private'
  mimeType?: string
}

/** Paths are relative to the disk root. Throws on paths that escape it ('../'). */
export interface Filesystem {
  exists(path: string): Promise<boolean>
  missing(path: string): Promise<boolean>
  get(path: string): Promise<string>
  getBytes(path: string): Promise<Uint8Array>
  readStream(path: string): Promise<ReadableStream<Uint8Array>>
  put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options?: PutOptions): Promise<boolean>
  /** Stores under a generated unique name. Returns the stored path. */
  putFile(directory: string, file: UploadedFile, options?: PutOptions): Promise<string>
  putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions): Promise<string>
  delete(paths: string | string[]): Promise<boolean>
  copy(from: string, to: string): Promise<boolean>
  move(from: string, to: string): Promise<boolean>
  size(path: string): Promise<number>
  lastModified(path: string): Promise<Date>
  mimeType(path: string): Promise<string | undefined>
  url(path: string): string
  temporaryUrl(path: string, expiresAt: Date): Promise<string>
  files(directory?: string, recursive?: boolean): Promise<string[]>
  directories(directory?: string, recursive?: boolean): Promise<string[]>
  makeDirectory(path: string): Promise<boolean>
  deleteDirectory(path: string): Promise<boolean>
  /** Absolute local path (local disks only). */
  path(path: string): string
}

export interface FilesystemManager extends Filesystem {
  disk(name?: string): Filesystem
  extend(driver: string, factory: (config: Record<string, unknown>) => Filesystem): void
}
export const FilesystemManager = token<FilesystemManager>('Filesystem.Manager')
