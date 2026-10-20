import { UrlGenerator, ValidationFactory, type UploadedFile } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { stateOf, type Component } from './Component'
import { LiveError, UploadValidationError } from './errors'
import { TemporaryUploadedFile, uploadSetting } from './TemporaryUploadedFile'
import { cleanupOldUploads, storeTemporaryFiles, temporaryFileFromReference, temporaryFileReference, uploadRules } from './uploads'
import type { ComponentConstructor } from './WithPagination'

/** Marks the prototypes WithFileUploads() creates (Symbol.for, so two copies of the package agree). */
const UPLOADS = Symbol.for('oriel:live.uploads')

/** The calls the client makes for `o:model` on a file input (Livewire's), handled only for WithFileUploads components. */
export const UPLOAD_CALLS: ReadonlySet<string> = new Set(['_startUpload', '_finishUpload', '_uploadErrored', '_removeUpload'])

/**
 * Livewire's WithFileUploads: `class Profile extends WithFileUploads(Component)`. A file input with `o:model="photo"`
 * uploads the file to the temporary directory as soon as it is picked, then sets `photo` to a TemporaryUploadedFile
 * (`<input type="file" multiple>` sets an array), through `updatingPhoto()`/`updatedPhoto()` like any update. Validate
 * it with the file rules, preview it with `temporaryUrl()`, store it with `store()`.
 */
export function WithFileUploads<TBase extends ComponentConstructor>(Base: TBase): TBase {
  abstract class WithFileUploadsMixin extends Base {}
  Object.defineProperty(WithFileUploadsMixin.prototype, UPLOADS, { value: true })
  return WithFileUploadsMixin
}

/** Whether a component class was built with WithFileUploads(). */
export function usesFileUploads(component: Component): boolean {
  return (component as unknown as Record<symbol, unknown>)[UPLOADS] === true
}

/** Sets a property the way an update does: its checks and its updating/updated hooks (the manager's applyUpdate). */
export type ApplyUpdate = (path: string, value: unknown) => Promise<void>

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const read = (component: Component, path: string): unknown =>
  path.split('.').reduce<unknown>((node, segment) => (isRecord(node) || Array.isArray(node) ? (node as Record<string, unknown>)[segment] : undefined), component)

/** The upload's errors as the error bag holds them; anything malformed is Livewire's "failed to upload". */
function uploadErrors(name: string, errors: unknown, multiple: boolean): Record<string, string[]> {
  if (typeof errors === 'string') {
    try {
      const replaced = errors.replace(multiple ? /files/gi : /files\.0/gi, name)
      const bag = (JSON.parse(replaced) as { errors?: unknown }).errors
      if (isRecord(bag) && Object.values(bag).every((messages) => Array.isArray(messages) && messages.every((message) => typeof message === 'string'))) {
        return bag as Record<string, string[]>
      }
    } catch {
      // Not the upload route's JSON: the generic message below.
    }
  }
  return { [name]: [`The ${name} failed to upload.`] }
}

/**
 * Runs one of UPLOAD_CALLS on `component` and returns what the client receives: the signed upload URL
 * (`_startUpload`), the stored names (`_finishUpload`, `_removeUpload`). `_uploadErrored` throws the upload's
 * validation errors, which the component re-renders with.
 */
export async function runUploadCall(component: Component, method: string, params: unknown[], update: ApplyUpdate): Promise<unknown> {
  if (!usesFileUploads(component)) {
    throw new LiveError(`Cannot handle file upload without [WithFileUploads] on the [${stateOf(component).name}] component class.`)
  }
  const [name, value, multiple] = [String(params[0] ?? ''), params[1], params[2] === true]
  switch (method) {
    case '_startUpload':
      component.skipRender()
      return inject(UrlGenerator).temporarySignedRoute('live.upload-file', uploadSetting('max_upload_time') * 60, undefined, false)
    case '_finishUpload': {
      await cleanupOldUploads()
      const files = (Array.isArray(value) ? value : []).map((reference) => temporaryFileFromReference(reference, stateOf(component).name))
      const current = read(component, name)
      // A single upload into an array property adds to it (Livewire's).
      const next = multiple ? files : Array.isArray(current) ? [...(current as unknown[]), ...files] : (files[0] ?? null)
      await update(name, next)
      return files.map((file) => file.filename)
    }
    case '_uploadErrored':
      throw new UploadValidationError(uploadErrors(name, value, multiple))
    case '_removeUpload': {
      const filename = String(value ?? '')
      const current = read(component, name)
      if (Array.isArray(current)) {
        const removed = current.filter((file) => file instanceof TemporaryUploadedFile && file.filename === filename) as TemporaryUploadedFile[]
        for (const file of removed) await file.delete()
        await update(
          name,
          current.filter((file) => !removed.includes(file as TemporaryUploadedFile)),
        )
      } else if (current instanceof TemporaryUploadedFile && current.filename === filename) {
        await current.delete()
        await update(name, null)
      }
      return filename
    }
  }
  throw new LiveError(`Unknown upload call [${method}].`)
}

/**
 * What Live.test()'s set() does with files: what the browser and the upload route do, run directly. Checks them
 * against the upload rules and stores them; returns their references, or the route's 422 body when a rule fails.
 */
export async function uploadForTest(files: readonly UploadedFile[]): Promise<{ references: string[] } | { errors: string }> {
  try {
    await inject(ValidationFactory).make({ files: [...files] }, { 'files.*': uploadRules() }).validated()
  } catch (error) {
    const errors = (error as { kind?: unknown; errors?: unknown }).errors
    if ((error as { kind?: unknown }).kind !== 'Validation' || !isRecord(errors)) throw error
    return { errors: JSON.stringify({ errors }) }
  }
  return { references: (await storeTemporaryFiles(files)).map(temporaryFileReference) }
}
