import { afterNextRender, DestroyRef, Directive, ElementRef, inject, input, output, signal } from '@angular/core'
import {
  FormComponentResetSymbol,
  formDataToObject,
  isUrlMethodPair,
  mergeDataIntoQueryString,
  resetFormFields,
  type Errors,
  type FormDataConvertible,
  type Method,
  type Page,
  type Progress,
  type QueryStringArrayFormatOption,
  type UrlMethodPair,
  type VisitOptions,
} from '@inertiajs/core'
import { createForm } from '@orieljs/inertia-client'

type FieldData = Record<string, FormDataConvertible>

/** Field values compared as FormData gives them: strings, files (by identity), and the arrays and objects of them. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || a instanceof Blob || b instanceof Blob) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same((a as FieldData)[key], (b as FieldData)[key]))
}

/**
 * Inertia's `<Form>` as a directive on a plain HTML form: `<form oForm action="/posts" method="post" #form="oForm">`
 * submits its fields with an Inertia visit, with no form state to keep in sync. `[action]` also takes a `route()`
 * url-method pair. Read `form.errors`, `form.processing`, `form.progress`, `form.isDirty` (signals behind getters, so
 * OnPush and zoneless templates follow them); `resetOnSuccess`, `resetOnError` and `setDefaultsOnSuccess` act on the
 * fields. The visit callbacks go in `[options]`; `(success)`, `(failure)` and `(submitComplete)` are outputs.
 * Precognition (`validate()`) is not offered here.
 */
@Directive({
  selector: 'form[oForm]',
  exportAs: 'oForm',
  host: {
    '[attr.action]': 'url()',
    '[attr.method]': 'verb()',
    '[attr.inert]': "disableWhileProcessing() && processing ? '' : null",
    '(submit)': 'onSubmit($event)',
  },
})
export class Form {
  readonly action = input<string | UrlMethodPair>('')
  readonly method = input<Method | Uppercase<Method>>('get')
  readonly headers = input<Record<string, string>>({})
  readonly queryStringArrayFormat = input<QueryStringArrayFormatOption>('brackets')
  readonly errorBag = input<string | null>(null)
  readonly showProgress = input(true)
  readonly transform = input<(data: FieldData) => FieldData>((data) => data)
  /** Visit options and callbacks (onBefore, onStart, onProgress, onFinish, …), applied last. */
  readonly options = input<Omit<VisitOptions, 'data'>>({})
  readonly disableWhileProcessing = input(false)
  readonly cancelOnUnmount = input(false)
  readonly resetOnSuccess = input<boolean | string[]>(false)
  readonly resetOnError = input<boolean | string[]>(false)
  readonly setDefaultsOnSuccess = input(false)
  readonly success = output<Page>()
  readonly failure = output<Errors>()
  readonly submitComplete = output<{ reset: (...fields: string[]) => void; defaults: () => void }>()

  private readonly element = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement
  private readonly helper = createForm<FieldData>({})
  private readonly version = signal(0)
  private readonly dirty = signal(false)
  private defaultData: FormData | undefined

  constructor() {
    const unsubscribe = this.helper.subscribe(() => this.version.update((value) => value + 1))
    const updateDirty = (event: Event) => {
      // reset() fires a reset event of its own: the browser must not reset the fields to their HTML values then.
      if (event.type === 'reset' && (event as CustomEvent).detail?.[FormComponentResetSymbol] === true) event.preventDefault()
      queueMicrotask(() => this.dirty.set(event.type === 'reset' ? false : !same(this.getData(), formDataToObject(this.defaultData ?? this.getFormData()))))
    }
    afterNextRender(() => {
      this.defaultData = this.getFormData()
      for (const type of ['input', 'change', 'reset']) this.element.addEventListener(type, updateDirty)
    })
    inject(DestroyRef).onDestroy(() => {
      unsubscribe()
      for (const type of ['input', 'change', 'reset']) this.element.removeEventListener(type, updateDirty)
      if (this.cancelOnUnmount()) this.helper.cancel()
    })
  }

  get errors(): Record<string, string> {
    this.version()
    return this.helper.errors as Record<string, string>
  }

  get hasErrors(): boolean {
    this.version()
    return this.helper.hasErrors
  }

  get processing(): boolean {
    this.version()
    return this.helper.processing
  }

  get progress(): Progress | null {
    this.version()
    return this.helper.progress
  }

  get wasSuccessful(): boolean {
    this.version()
    return this.helper.wasSuccessful
  }

  get recentlySuccessful(): boolean {
    this.version()
    return this.helper.recentlySuccessful
  }

  /** Whether the fields differ from their defaults (the values they had when the form rendered, or at defaults()). */
  get isDirty(): boolean {
    return this.dirty()
  }

  protected verb(): Method {
    const action = this.action()
    return isUrlMethodPair(action) ? action.method : (this.method().toLowerCase() as Method)
  }

  protected url(): string {
    const action = this.action()
    return isUrlMethodPair(action) ? action.url : action
  }

  /** The fields as FormData (the page's: where a test runs a DOM beside the server, the global one is the server's). */
  getFormData(submitter?: HTMLElement | null): FormData {
    return new window.FormData(this.element, submitter ?? undefined)
  }

  getData(submitter?: HTMLElement | null): FieldData {
    return formDataToObject(this.getFormData(submitter))
  }

  clearErrors(...fields: string[]): void {
    this.helper.clearErrors(...(fields as never[]))
  }

  resetAndClearErrors(...fields: string[]): void {
    this.clearErrors(...fields)
    this.reset(...fields)
  }

  setError(field: string | Record<string, string>, message?: string): void {
    if (typeof field === 'string') this.helper.setError(field as never, message ?? '')
    else this.helper.setError(field)
  }

  /** Puts the fields (all, or those named) back to their defaults. */
  reset(...fields: string[]): void {
    resetFormFields(this.element, this.defaultData ?? this.getFormData(), fields)
    this.helper.reset(...(fields as never[]))
  }

  /** Makes the fields' current values their defaults. */
  defaults(): void {
    this.defaultData = this.getFormData()
    this.dirty.set(false)
  }

  cancel(): void {
    this.helper.cancel()
  }

  submit(submitter?: HTMLElement | null): void {
    const method = this.verb()
    const [target, data] = mergeDataIntoQueryString(method, this.url(), this.getData(submitter), this.queryStringArrayFormat())
    if (submitter?.getAttribute('formtarget') === '_blank' && method === 'get') {
      window.open(target, '_blank')
      return
    }
    const transform = this.transform()
    this.helper.transform(() => transform(data as FieldData))
    const resetBy = (option: boolean | string[]) => (option === true ? this.reset() : Array.isArray(option) && option.length > 0 ? this.reset(...option) : undefined)
    const options = this.options()
    this.helper.submit(method, target, {
      headers: this.headers(),
      queryStringArrayFormat: this.queryStringArrayFormat(),
      errorBag: this.errorBag(),
      showProgress: this.showProgress(),
      ...options,
      onSuccess: async (page) => {
        const result = await options.onSuccess?.(page)
        this.success.emit(page)
        this.submitComplete.emit({ reset: (...fields) => this.reset(...fields), defaults: () => this.defaults() })
        resetBy(this.resetOnSuccess())
        if (this.setDefaultsOnSuccess()) this.defaults()
        return result
      },
      onError: (errors) => {
        options.onError?.(errors)
        this.failure.emit(errors)
        resetBy(this.resetOnError())
      },
    })
  }

  protected onSubmit(event: SubmitEvent): void {
    event.preventDefault()
    this.submit(event.submitter)
  }
}
