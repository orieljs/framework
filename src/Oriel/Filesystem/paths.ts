import { resolve, sep } from 'node:path'
import { Str } from '@orieljs/support'
import { PathTraversalError } from './errors'

/**
 * Resolves `path` against `root`, throwing PathTraversalError if the result would escape the root
 * (a `../` climb, or an absolute path that replaces the root entirely). `root` itself is always allowed.
 */
export function resolveDiskPath(root: string, path: string): string {
  const resolvedRoot = resolve(root)
  const resolved = resolve(resolvedRoot, path)
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + sep)) {
    throw new PathTraversalError(path)
  }
  return resolved
}

/** Joins a directory and a name with a single `/`, tolerating an empty directory or trailing slash. */
export function joinDiskPath(directory: string, name: string): string {
  const trimmed = directory.replace(/\/+$/, '')
  return trimmed === '' ? name : `${trimmed}/${name}`
}

/**
 * A random 40-character name for `putFile()`. The client-supplied `extension` (without a leading dot) is kept only
 * when it is purely alphanumeric; anything else (a `/`, `\`, `..`, whitespace, ...) is dropped entirely so it can
 * never steer the file out of the target directory.
 */
export function uniqueFileName(extension: string): string {
  return /^[a-z0-9]+$/i.test(extension) ? `${Str.random(40)}.${extension}` : Str.random(40)
}

/** A key as it appears in an object's URL: each segment encoded per RFC 3986 (also `!'()*`), the slashes kept. */
export function encodeKey(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/')
}
