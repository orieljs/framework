import { Session, ViewFactory, type View } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { e, HtmlString } from './Html'

/** view() → the ViewFactory; view('posts.index', data) → a View to return from a route or render. */
export function view(): ViewFactory
export function view(name: string, data?: Record<string, unknown>): View
export function view(name?: string, data: Record<string, unknown> = {}): ViewFactory | View {
  const factory = inject(ViewFactory)
  return name === undefined ? factory : factory.make(name, data)
}

/** Blade's @csrf / csrf_field(): the hidden _token input for the current request's session. */
export function csrfField(): HtmlString {
  return new HtmlString(`<input type="hidden" name="_token" value="${e(inject(Session).token())}" autocomplete="off">`)
}

/** Blade's @method('PUT') / method_field(): spoofs PUT/PATCH/DELETE from an HTML form. */
export function methodField(method: string): HtmlString {
  return new HtmlString(`<input type="hidden" name="_method" value="${e(method.toUpperCase())}">`)
}
