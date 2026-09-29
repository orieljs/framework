import type { ErrorKind, OrielError } from '@orieljs/contracts'

/**
 * A path escaped the disk root (e.g. `../../etc/passwd`, or an absolute path). Never served.
 *
 * `kind: 'Server'`, not `'Http'`: this isn't a condition Laravel maps to a specific HTTP status either — an
 * uncaught path escape is a security-relevant internal failure, reported and rendered as a generic 500 unless
 * `app.debug` is on, exactly like the other errors in this file.
 */
export class PathTraversalError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly path: string) {
    super(`Path traversal detected: "${path}" resolves outside the disk root.`)
    this.name = 'PathTraversalError'
  }
}

/** `kind: 'Server'`: an uncaught `Storage::get()` miss is a reported 500 in Laravel too, not a 404. */
export class FileNotFoundError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly path: string) {
    super(`File not found at path: ${path}`)
    this.name = 'FileNotFoundError'
  }
}

export class UnknownDiskError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly disk: string) {
    super(`Disk [${disk}] is not defined in config('filesystems.disks').`)
    this.name = 'UnknownDiskError'
  }
}

export class UnknownFilesystemDriverError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(readonly driver: string) {
    super(`Filesystem driver [${driver}] is not registered. Use FilesystemManager.extend() to add it.`)
    this.name = 'UnknownFilesystemDriverError'
  }
}

/** An operation the driver genuinely can't do (local disks with no configured `url`, S3's `path()`, local `temporaryUrl()`). */
export class UnsupportedOperationError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  constructor(operation: string, reason: string) {
    super(`${operation}() is not supported: ${reason}`)
    this.name = 'UnsupportedOperationError'
  }
}
