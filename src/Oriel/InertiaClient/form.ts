import { config, router, type Errors, type Method, type Progress, type RequestPayload, type VisitOptions } from '@inertiajs/core'

type Data = Record<string, unknown>
type Listener = () => void

/** A field value the form keeps whole: dotted keys don't reach into it. */
type FormLeaf = string | number | boolean | bigint | symbol | null | undefined | Date | Blob | ((...args: never[]) => unknown)

/**
 * A form's field names, dotted for nested fields ('title', 'address.city', 'tags.0'), as Inertia's useForm names them.
 * (@inertiajs/core's FormDataKeys needs the DOM types; this one also works in a program without them.)
 */
export type FormKey<T> = 0 extends 1 & T
  ? string
  : T extends FormLeaf
    ? never
    : T extends readonly unknown[]
      ? `${number}` | DottedKey<`${number}`, T[number]>
      : string extends keyof T
        ? string
        : { [K in keyof T & string]: K | DottedKey<K, T[K]> }[keyof T & string]

type DottedKey<K extends string, V> = 0 extends 1 & V ? `${K}.${string}` : NonNullable<V> extends FormLeaf ? never : `${K}.${FormKey<NonNullable<V>>}`

/** The type of the field a FormKey names (unknown for a key cast to `never`, the workaround before keys were typed). */
export type FormValue<T, K extends string> = [K] extends [never] ? unknown : FieldValue<T, K>

type FieldValue<T, K extends string> = K extends `${infer Head}.${infer Rest}`
  ? unknown extends FieldOf<T, Head>
    ? unknown
    : FieldValue<NonNullable<FieldOf<T, Head>>, Rest>
  : FieldOf<T, K>

type FieldOf<T, K extends string> = T extends readonly (infer E)[] ? (K extends `${number}` ? E : never) : K extends keyof T ? T[K] : never

/** Form options passed through to the visit; the helper wraps the callbacks. */
export type FormSubmitOptions = Omit<VisitOptions, 'data'>

/** The state a form helper exposes (what React's useForm returns, minus the framework plumbing). */
export interface FormState<T extends object> {
  readonly data: T
  readonly defaults: T
  readonly errors: Partial<Record<keyof T | string, string>>
  readonly hasErrors: boolean
  readonly isDirty: boolean
  readonly processing: boolean
  readonly progress: Progress | null
  readonly wasSuccessful: boolean
  readonly recentlySuccessful: boolean
}

/**
 * A framework-agnostic form helper on the real Inertia router: the core that Solid and Angular adapters wrap in
 * signals (React, Vue and Svelte use the official useForm). Every change notifies subscribers. The data may be
 * declared as an interface; fields are named like the official useForm's, dotted for nested ones ('address.city').
 */
export interface FormHelper<T extends object> extends FormState<T> {
  subscribe(listener: Listener): () => void
  setData<K extends FormKey<T>>(key: K, value: FormValue<T, K>): void
  setData(data: Partial<T> | ((data: T) => T)): void
  setDefaults(): void
  setDefaults<K extends FormKey<T>>(key: K, value: FormValue<T, K>): void
  setDefaults(fields: Partial<T>): void
  reset(...fields: Array<FormKey<T>>): void
  clearErrors(...fields: Array<FormKey<T>>): void
  resetAndClearErrors(...fields: Array<FormKey<T>>): void
  setError(field: FormKey<T>, message: string): void
  setError(errors: Record<string, string>): void
  transform(callback: (data: T) => Data): void
  submit(method: Method, url: string, options?: FormSubmitOptions): void
  get(url: string, options?: FormSubmitOptions): void
  post(url: string, options?: FormSubmitOptions): void
  put(url: string, options?: FormSubmitOptions): void
  patch(url: string, options?: FormSubmitOptions): void
  delete(url: string, options?: FormSubmitOptions): void
  cancel(): void
}

const isPlain = (value: object) => Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null

/** Deep-copies plain objects, arrays and dates; files, blobs and other instances are kept by reference so identity comparison holds. */
function clone<V>(value: V): V {
  if (typeof value !== 'object' || value === null) return value
  if (value instanceof Date) return new Date(value.getTime()) as V
  if (!isPlain(value)) return value
  if (Array.isArray(value)) return value.map(clone) as V
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clone(entry)])) as V
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (!isPlain(a) || !isPlain(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => Object.hasOwn(b, key) && equal((a as Data)[key], (b as Data)[key]))
}

function getPath(target: Data, path: string): unknown {
  return path.split('.').reduce<unknown>((current, segment) => (typeof current === 'object' && current !== null ? (current as Data)[segment] : undefined), target)
}

function hasPath(target: Data, path: string): boolean {
  const segments = path.split('.')
  const last = segments.pop()!
  const parent = segments.length === 0 ? target : getPath(target, segments.join('.'))
  return typeof parent === 'object' && parent !== null && Object.hasOwn(parent, last)
}

/**
 * A copy of `target` with `path` set to `value`: the plain objects and arrays along the path are copied, so whoever
 * holds the old ones (a computed, an OnPush child) sees the change; everything off the path stays shared. Other
 * instances along the path (a File, a class) are written in place, as before.
 */
function withPath<V>(target: V, path: string, value: unknown): V {
  const [segment, ...rest] = path.split('.') as [string, ...string[]]
  const node = typeof target === 'object' && target !== null ? (target as Data) : {}
  const next = rest.length === 0 ? value : withPath(node[segment], rest.join('.'), value)
  if (!isPlain(node)) {
    node[segment] = next
    return node as V
  }
  const copy = (Array.isArray(node) ? [...node] : { ...node }) as Data
  copy[segment] = next
  return copy as V
}

function setPath<V extends Data>(target: V, path: string, value: unknown): V {
  const segments = path.split('.')
  const last = segments.pop()!
  let current: Data = target
  for (const segment of segments) {
    if (typeof current[segment] !== 'object' || current[segment] === null) current[segment] = {}
    current = current[segment] as Data
  }
  current[last] = value
  return target
}

/** createForm({ title: '' }): a headless form helper (Inertia's useForm without remember or Precognition). */
export function createForm<T extends object>(initial: T | (() => T)): FormHelper<T> {
  return createDataForm(initial as unknown as Data | (() => Data)) as unknown as FormHelper<T>
}

/** The helper itself, over plain records (the public type takes interfaces too). */
function createDataForm<T extends Data>(initial: T | (() => T)): FormHelper<T> {
  const resolve = (): T => clone(typeof initial === 'function' ? (initial as () => T)() : initial)
  const listeners = new Set<Listener>()
  let data = resolve()
  let defaults = clone(data)
  let errors: Record<string, string> = {}
  let processing = false
  let progress: Progress | null = null
  let wasSuccessful = false
  let recentlySuccessful = false
  let recentlyTimer: ReturnType<typeof setTimeout> | undefined
  let transformer: (data: T) => Data = (value) => value
  let cancelToken: { cancel(): void } | undefined
  let defaultsSetInOnSuccess = false

  const notify = () => {
    for (const listener of [...listeners]) listener()
  }

  const clearErrors = (...fields: string[]) => {
    errors = fields.length === 0 ? {} : Object.fromEntries(Object.entries(errors).filter(([field]) => !fields.includes(field)))
    notify()
  }

  const setError = (fieldOrErrors: string | Record<string, string>, message?: string) => {
    errors = { ...errors, ...(typeof fieldOrErrors === 'string' ? { [fieldOrErrors]: message ?? '' } : fieldOrErrors) }
    notify()
  }

  const reset = (...fields: string[]) => {
    const source = typeof initial === 'function' ? resolve() : clone(defaults)
    if (fields.length === 0) {
      if (typeof initial === 'function') defaults = clone(source)
      data = source
    } else {
      let next = data
      for (const field of fields) if (hasPath(source, field)) next = withPath(next, field, getPath(source, field))
      data = next
    }
    notify()
  }

  const submit = (method: Method, url: string, options: FormSubmitOptions = {}) => {
    defaultsSetInOnSuccess = false
    const payload = transformer(data) as RequestPayload
    const visit: VisitOptions = {
      ...options,
      onCancelToken: (token) => {
        cancelToken = token
        return options.onCancelToken?.(token)
      },
      onBefore: (pending) => {
        wasSuccessful = false
        recentlySuccessful = false
        clearTimeout(recentlyTimer)
        notify()
        return options.onBefore?.(pending)
      },
      onStart: (pending) => {
        processing = true
        notify()
        return options.onStart?.(pending)
      },
      onProgress: (event) => {
        progress = event ?? null
        notify()
        return options.onProgress?.(event)
      },
      onSuccess: async (page) => {
        errors = {}
        wasSuccessful = true
        recentlySuccessful = true
        recentlyTimer = setTimeout(() => {
          recentlySuccessful = false
          notify()
        }, config.get('form.recentlySuccessfulDuration') as number)
        notify()
        const result = await options.onSuccess?.(page)
        if (!defaultsSetInOnSuccess) defaults = clone(data)
        notify()
        return result
      },
      onError: (received: Errors) => {
        errors = Object.fromEntries(Object.entries(received).map(([field, value]) => [field, Array.isArray(value) ? String(value[0] ?? '') : String(value)]))
        notify()
        return options.onError?.(received)
      },
      onCancel: () => options.onCancel?.(),
      onFinish: (visitInfo) => {
        processing = false
        progress = null
        cancelToken = undefined
        notify()
        return options.onFinish?.(visitInfo)
      },
    }
    if (method === 'delete') router.delete(url, { ...visit, data: payload })
    else router[method](url, payload, visit)
  }

  const helper = {
    get data() {
      return data
    },
    get defaults() {
      return defaults
    },
    get errors() {
      return errors
    },
    get hasErrors() {
      return Object.keys(errors).length > 0
    },
    get isDirty() {
      return !equal(data, defaults)
    },
    get processing() {
      return processing
    },
    get progress() {
      return progress
    },
    get wasSuccessful() {
      return wasSuccessful
    },
    get recentlySuccessful() {
      return recentlySuccessful
    },
    subscribe(listener: Listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    setData(keyOrData: string | Partial<T> | ((data: T) => T), value?: unknown) {
      if (typeof keyOrData === 'string') data = withPath(data, keyOrData, value)
      else if (typeof keyOrData === 'function') data = keyOrData(data)
      else data = { ...data, ...keyOrData }
      notify()
    },
    setDefaults(keyOrFields?: string | Partial<T>, value?: unknown) {
      defaultsSetInOnSuccess = true
      if (keyOrFields === undefined) defaults = clone(data)
      else if (typeof keyOrFields === 'string') defaults = setPath(clone(defaults), keyOrFields, value)
      else defaults = { ...clone(defaults), ...keyOrFields }
      notify()
    },
    reset,
    clearErrors,
    resetAndClearErrors(...fields: string[]) {
      reset(...fields)
      clearErrors(...fields)
    },
    setError,
    transform(callback: (data: T) => Data) {
      transformer = callback
    },
    submit,
    get: (url: string, options?: FormSubmitOptions) => submit('get', url, options),
    post: (url: string, options?: FormSubmitOptions) => submit('post', url, options),
    put: (url: string, options?: FormSubmitOptions) => submit('put', url, options),
    patch: (url: string, options?: FormSubmitOptions) => submit('patch', url, options),
    delete: (url: string, options?: FormSubmitOptions) => submit('delete', url, options),
    cancel() {
      cancelToken?.cancel()
    },
  }
  return helper as unknown as FormHelper<T>
}
