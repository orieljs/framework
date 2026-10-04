// First: the browser globals (window, document, events) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, computed, runInInjectionContext, type ApplicationRef } from '@angular/core'
import { createApplication } from '@angular/platform-browser'
import { router, type VisitOptions } from '@inertiajs/core'
import { useForm } from '@orieljs/inertia-angular'
import { afterEach, expect, test, vi } from 'vitest'
import { renderComponent, text } from './helpers'

@Component({
  selector: 'test-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <input #title name="title" [value]="form.data.title" (input)="form.setData('title', title.value)" />
    <span id="error">{{ form.errors.title }}</span>
    <span id="processing">{{ form.processing ? 'busy' : 'idle' }}</span>
    <span id="dirty">{{ form.isDirty }}</span>
    <button id="submit" (click)="form.post('/posts')">Save</button>
  `,
})
class FormPage {
  readonly form = useForm({ title: '', tags: [] as string[] })
}

let app: ApplicationRef | undefined
afterEach(() => {
  vi.restoreAllMocks()
  app?.destroy()
  app = undefined
  document.body.innerHTML = ''
})

test('the state getters are signals: computed() follows setData, setError, reset and clearErrors', async () => {
  app = await createApplication()
  const form = runInInjectionContext(app.injector, () => useForm({ title: 'a' }))
  const title = computed(() => form.data.title)
  const hasErrors = computed(() => form.hasErrors)
  const dirty = computed(() => form.isDirty)
  expect([title(), hasErrors(), dirty()]).toEqual(['a', false, false])
  form.setData('title', 'b')
  form.setError('title', 'Too short.')
  expect([title(), hasErrors(), dirty()]).toEqual(['b', true, true])
  form.reset()
  form.clearErrors()
  expect([title(), hasErrors(), dirty()]).toEqual(['a', false, false])
})

test('an OnPush template re-renders when the form changes (zoneless)', async () => {
  const rendered = await renderComponent(FormPage)
  app = rendered.app
  const input = document.querySelector<HTMLInputElement>('input[name="title"]')!
  input.value = 'Hello'
  input.dispatchEvent(new Event('input'))
  await app.whenStable()
  expect(rendered.ref.instance.form.data.title).toBe('Hello')
  expect(text('#dirty')).toBe('true')
  rendered.ref.instance.form.setError('title', 'Taken.')
  await app.whenStable()
  expect(text('#error')).toBe('Taken.')
})

test('submits through the router: processing while the visit runs, errors from the response', async () => {
  let options: VisitOptions = {}
  const post = vi.spyOn(router, 'post').mockImplementation((_url, _data, visit) => void (options = visit ?? {}))
  const rendered = await renderComponent(FormPage)
  app = rendered.app
  document.querySelector<HTMLElement>('#submit')!.click()
  expect(post).toHaveBeenCalledWith('/posts', { title: '', tags: [] }, expect.any(Object))
  options.onStart!({} as never)
  await app.whenStable()
  expect(text('#processing')).toBe('busy')
  options.onError!({ title: 'The title field is required.' })
  options.onFinish!({} as never)
  await app.whenStable()
  expect(text('#processing')).toBe('idle')
  expect(text('#error')).toBe('The title field is required.')
})

test('needs an injection context', () => {
  expect(() => useForm({ title: '' })).toThrow()
})
