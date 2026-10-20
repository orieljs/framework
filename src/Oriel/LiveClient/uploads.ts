import { closestComponent, uploader, type Commit, type Component, type UploadCallbacks } from './component'
import { setLoading } from './features'
import { track, xsrfToken } from './request'
import { directiveOf } from './utils'

/** One upload of one property: its files and what to tell when it ends. */
interface Upload extends UploadCallbacks {
  files: File[]
  multiple: boolean
  request?: XMLHttpRequest
  cancelled?: true
}

const noop = (): void => undefined
/** The uploads of each component, per property: the first is running, the others wait for it (Livewire's bag). */
const queues = new WeakMap<Component, Map<string, Upload[]>>()

function queueOf(component: Component, name: string): Upload[] {
  let byName = queues.get(component)
  if (byName === undefined) queues.set(component, (byName = new Map()))
  let queue = byName.get(name)
  if (queue === undefined) byName.set(name, (queue = []))
  return queue
}

/** POSTs the files to the signed URL, reporting progress; resolves with the status and body (status 0: no answer). */
function send(url: string, upload: Upload): Promise<{ status: number; body: string }> {
  return new Promise((resolve) => {
    const request = new window.XMLHttpRequest()
    upload.request = request
    request.open('POST', url)
    request.setRequestHeader('Accept', 'application/json')
    const token = xsrfToken()
    if (token !== undefined) request.setRequestHeader('X-XSRF-TOKEN', token)
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) upload.progress({ detail: { progress: Math.floor((event.loaded * 100) / event.total) } })
    })
    request.addEventListener('load', () => resolve({ status: request.status, body: request.responseText }))
    request.addEventListener('error', () => resolve({ status: 0, body: '' }))
    request.addEventListener('abort', () => resolve({ status: -1, body: '' }))
    const form = new window.FormData()
    for (const file of upload.files) form.append('files[]', file, file.name)
    request.send(form)
  })
}

/**
 * Livewire's upload: `_startUpload` answers a signed URL, the files go there (o:loading with o:target on the property
 * shows meanwhile), then `_finishUpload` sets the property, or `_uploadErrored` puts the route's errors on it.
 */
async function run(component: Component, name: string, upload: Upload): Promise<void> {
  const info = upload.files.map((file) => ({ name: file.name, size: file.size, type: file.type }))
  const uploading: Commit = { component, updates: { [name]: true }, calls: [] }
  // While it runs, the responses leave the input's files alone (its property is still empty).
  component.uploads.add(name)
  try {
    const url = (await component.call('_startUpload', [name, info, upload.multiple])) as string
    if (upload.cancelled) return
    setLoading(component, true, uploading)
    const { status, body } = await send(url, upload)
    if (status === -1) return
    if (status >= 200 && status < 300) {
      const paths = (JSON.parse(body) as { paths: string[] }).paths
      const names = (await component.call('_finishUpload', [name, paths, upload.multiple])) as string[]
      upload.finish(upload.multiple ? names : names[0]!)
    } else {
      await component.call('_uploadErrored', [name, status === 422 ? body : null, upload.multiple])
      upload.error()
    }
  } catch {
    upload.error()
  } finally {
    component.uploads.delete(name)
    setLoading(component, false, uploading)
    const queue = queueOf(component, name)
    if (queue[0] === upload) queue.shift()
    if (queue.length > 0) void track(run(component, name, queue[0]!))
  }
}

/** Queues an upload of `files` into the property `name`; it starts once the property's earlier uploads are done. */
export function upload(component: Component, name: string, files: File[], multiple: boolean, callbacks: Partial<UploadCallbacks> = {}): void {
  const queue = queueOf(component, name)
  const { finish = noop, error = noop, progress = noop, cancel = noop } = callbacks
  queue.push({ files, multiple, finish, error, progress, cancel })
  if (queue.length === 1) void track(run(component, name, queue[0]!))
}

/** Stops the running upload of `name` (its request is aborted, nothing is set). */
export function cancelUpload(component: Component, name: string, cancelled: () => void = noop): void {
  const current = queueOf(component, name)[0]
  if (current === undefined) return
  current.cancelled = true
  current.request?.abort()
  current.cancel()
  cancelled()
}

/** Takes one uploaded file (by its stored name) out of the property and off the temporary disk. */
export function removeUpload(component: Component, name: string, filename: string, finish: (filename: string) => void = noop): void {
  void track(
    component.call('_removeUpload', [name, filename]).then(
      () => finish(filename),
      () => undefined,
    ),
  )
}

/**
 * `o:model` on `<input type="file">`: the picked file (or files, with `multiple`) is uploaded at once. The input tells
 * how it goes with bubbling events: `live-upload-start`, `live-upload-progress` (`detail.progress`, 0–100),
 * `live-upload-finish`, `live-upload-error` and `live-upload-cancel`.
 */
function uploadFromInput(component: Component, input: HTMLInputElement, name: string): void {
  const files = Array.from(input.files ?? [])
  if (files.length === 0) return
  const tell = (type: string, detail: Record<string, unknown> = {}) =>
    input.dispatchEvent(new window.CustomEvent(type, { bubbles: true, detail: { id: component.id, property: name, ...detail } }))
  tell('live-upload-start')
  upload(component, name, files, input.multiple, {
    finish: () => tell('live-upload-finish'),
    error: () => tell('live-upload-error'),
    progress: (event) => tell('live-upload-progress', { progress: event.detail.progress }),
    cancel: () => {
      input.value = ''
      tell('live-upload-cancel')
    },
  })
}

/**
 * change and click on a file input with o:model: a change uploads what was picked; a click empties the input first, so
 * picking the same file again is a change too (Livewire's).
 */
export function onFileInput(event: Event): void {
  const input = event.target as HTMLInputElement | null
  if (input === null || input.tagName !== 'INPUT' || input.type !== 'file') return
  const model = directiveOf(input, 'model')
  const component = model === undefined ? undefined : closestComponent(input)
  if (model === undefined || component === undefined) return
  if (event.type === 'click') input.value = ''
  else if (event.type === 'change') uploadFromInput(component, input, model.value)
}

uploader.upload = upload
uploader.cancel = cancelUpload
uploader.remove = removeUpload
