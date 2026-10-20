import {
  FormComponentResetSymbol,
  formDataToObject,
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resetFormFields,
  type FormComponentProps,
  type FormDataConvertible,
  type Method,
  type Progress,
  type VisitOptions,
} from '@inertiajs/core'
import { createForm } from '@orieljs/inertia-client'
import { createComponent, createSignal, getOwner, mergeProps, onCleanup, onMount, splitProps, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { classProps } from './classes'

type FormData_ = Record<string, FormDataConvertible>

/** What `<Form>` gives its children and its `ref`: the form's state (reactive) and what can be done with it. */
export interface FormSlot {
  readonly errors: Record<string, string>
  readonly hasErrors: boolean
  readonly processing: boolean
  readonly progress: Progress | null
  readonly wasSuccessful: boolean
  readonly recentlySuccessful: boolean
  /** Whether the fields differ from their defaults (the values they had when the form mounted, or at defaults()). */
  readonly isDirty: boolean
  clearErrors(...fields: string[]): void
  resetAndClearErrors(...fields: string[]): void
  setError(field: string | Record<string, string>, message?: string): void
  /** Puts the fields (all, or those named) back to their defaults. */
  reset(...fields: string[]): void
  submit(submitter?: HTMLElement | null): void
  cancel(): void
  /** Makes the fields' current values their defaults. */
  defaults(): void
  getData(): FormData_
  getFormData(): FormData
}

export type FormProps = Omit<FormComponentProps, 'validateFiles' | 'validationTimeout' | 'withAllErrors' | 'optimistic' | 'component' | 'instant'> & {
  /** The fields: elements, or a function of the form's slot returning them. */
  children?: JSX.Element | ((form: FormSlot) => JSX.Element)
  /** Receives the form's slot. */
  ref?: (form: FormSlot) => void
  [attribute: string]: unknown
}

const OWN = [
  'action', 'method', 'headers', 'queryStringArrayFormat', 'errorBag', 'showProgress', 'invalidateCacheTags', 'transform', 'options',
  'onBefore', 'onStart', 'onProgress', 'onFinish', 'onCancel', 'onSuccess', 'onError', 'onCancelToken', 'onSubmitComplete',
  'disableWhileProcessing', 'cancelOnUnmount', 'resetOnSuccess', 'resetOnError', 'setDefaultsOnSuccess', 'children', 'ref',
] as const

/** Field values compared as FormData gives them: strings, files (by identity), and the arrays and objects of them. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || a instanceof Blob || b instanceof Blob) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same((a as FormData_)[key], (b as FormData_)[key]))
}

/**
 * Inertia's `<Form>`: a plain HTML form whose fields are submitted with an Inertia visit to `action` (a URL or a
 * `route()` url-method pair) by `method`, with no form state to keep in sync. Its children (or a function of its slot)
 * read the errors, processing, progress and isDirty; `resetOnSuccess`, `resetOnError` and `setDefaultsOnSuccess` act
 * on the fields. Other attributes go on the `<form>`. Precognition (`validate()`) is not offered here.
 */
export function Form(props: FormProps): JSX.Element {
  const [own, classes, attributes] = splitProps(props, OWN, ['class', 'classList'])
  const helper = createForm<FormData_>({})
  const [version, bump] = createSignal(undefined, { equals: false })
  const unsubscribe = helper.subscribe(() => bump())
  const [isDirty, setIsDirty] = createSignal(false)
  let element: HTMLFormElement | undefined
  let defaultData: FormData | undefined

  const method = (): Method => (isUrlMethodPair(own.action) ? own.action.method : ((own.method ?? 'get').toLowerCase() as Method))
  const url = (): string => (isUrlMethodPair(own.action) ? own.action.url : (own.action ?? ''))
  // The page's FormData (window's: where a test runs a DOM beside the server, the global one is the server's).
  const getFormData = (submitter?: HTMLElement | null): FormData => (element === undefined ? new window.FormData() : new window.FormData(element, submitter ?? undefined))
  const getData = (submitter?: HTMLElement | null): FormData_ => formDataToObject(getFormData(submitter))
  const updateDirty = (event: Event) => {
    // reset() fires a reset event of its own: the browser must not reset the fields to their HTML values then.
    if (event.type === 'reset' && (event as CustomEvent).detail?.[FormComponentResetSymbol] === true) event.preventDefault()
    queueMicrotask(() => setIsDirty(event.type === 'reset' ? false : !same(getData(), formDataToObject(defaultData ?? getFormData()))))
  }
  const reset = (...fields: string[]) => {
    if (element !== undefined) resetFormFields(element, defaultData ?? getFormData(), fields)
    helper.reset(...fields)
  }
  const defaults = () => {
    defaultData = getFormData()
    setIsDirty(false)
  }
  const resetBy = (option: boolean | readonly string[] | undefined) => {
    if (option === true) reset()
    else if (Array.isArray(option) && option.length > 0) reset(...option)
  }
  const submit = (submitter?: HTMLElement | null) => {
    const [target, data] = mergeDataIntoQueryString(method(), url(), getData(submitter), own.queryStringArrayFormat ?? 'brackets')
    if (submitter?.getAttribute('formtarget') === '_blank' && method() === 'get') {
      window.open(target, '_blank')
      return
    }
    const transform = own.transform ?? ((value: FormData_) => value)
    helper.transform(() => transform(data as FormData_))
    const options: Omit<VisitOptions, 'data'> = {
      headers: own.headers ?? {},
      queryStringArrayFormat: own.queryStringArrayFormat ?? 'brackets',
      errorBag: own.errorBag ?? null,
      showProgress: own.showProgress ?? true,
      invalidateCacheTags: own.invalidateCacheTags ?? [],
      onCancelToken: own.onCancelToken,
      onBefore: own.onBefore,
      onStart: own.onStart,
      onProgress: own.onProgress,
      onFinish: own.onFinish,
      onCancel: own.onCancel,
      onSuccess: async (...args) => {
        const result = await own.onSuccess?.(...args)
        own.onSubmitComplete?.({ reset, defaults })
        resetBy(own.resetOnSuccess)
        if (own.setDefaultsOnSuccess === true) defaults()
        return result
      },
      onError: (...args) => {
        own.onError?.(...args)
        resetBy(own.resetOnError)
      },
      ...own.options,
    }
    helper.submit(method(), target, options)
  }

  const slot: FormSlot = {
    get errors() {
      version()
      return helper.errors as Record<string, string>
    },
    get hasErrors() {
      version()
      return helper.hasErrors
    },
    get processing() {
      version()
      return helper.processing
    },
    get progress() {
      version()
      return helper.progress
    },
    get wasSuccessful() {
      version()
      return helper.wasSuccessful
    },
    get recentlySuccessful() {
      version()
      return helper.recentlySuccessful
    },
    get isDirty() {
      return isDirty()
    },
    clearErrors: (...fields) => helper.clearErrors(...(fields as never[])),
    resetAndClearErrors: (...fields) => {
      helper.clearErrors(...(fields as never[]))
      reset(...fields)
    },
    setError: (field, message) => (typeof field === 'string' ? helper.setError(field as never, message ?? '') : helper.setError(field)),
    reset,
    submit,
    cancel: () => helper.cancel(),
    defaults,
    getData: () => getData(),
    getFormData: () => getFormData(),
  }

  onMount(() => {
    defaultData = getFormData()
    for (const type of ['input', 'change', 'reset']) element?.addEventListener(type, updateDirty)
  })
  if (getOwner() !== null) {
    onCleanup(() => {
      unsubscribe()
      for (const type of ['input', 'change', 'reset']) element?.removeEventListener(type, updateDirty)
      if (own.cancelOnUnmount === true) helper.cancel()
    })
  }
  own.ref?.(slot)

  return createComponent(
    Dynamic,
    mergeProps(attributes, classProps(classes), {
      component: 'form',
      ref: (form: HTMLFormElement) => (element = form),
      get action() {
        return url()
      },
      get method() {
        return method()
      },
      get inert() {
        return own.disableWhileProcessing === true && slot.processing ? true : undefined
      },
      onSubmit: (event: SubmitEvent) => {
        event.preventDefault()
        submit(event.submitter)
      },
      get children() {
        return typeof own.children === 'function' ? own.children(slot) : own.children
      },
    }),
  )
}
