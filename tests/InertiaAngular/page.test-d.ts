// Type-only checks, compiled by `ngc -p tests/InertiaAngular/tsconfig.json` (pnpm typecheck), not run by Vitest.
import type { ApplicationRef, InputSignal, Signal } from '@angular/core'
import { Component, input } from '@angular/core'
import { createInertiaApp, useForm, usePage, type Errors, type InertiaForm, type PageProps, type TypedPage } from '@orieljs/inertia-angular'
import { expectTypeOf, test } from 'vitest'

interface Post {
  id: number
  title: string
}

// What `oriel inertia:types` generates (resources/js/oriel/pages.d.ts), for this program only.
declare module '@orieljs/inertia-client' {
  interface Pages {
    'Posts/Index': { posts: Post[] }
    'Posts/Show': { post: Post }
  }
  interface SharedPropsRegistry {
    shared: { auth: { user: { name: string } | null } }
  }
}

test('usePage<N>() is a signal of the typed page: own props, shared props and errors', () => {
  const page = usePage<'Posts/Index'>()
  expectTypeOf(page).toEqualTypeOf<Signal<TypedPage<'Posts/Index'>>>()
  expectTypeOf(page().component).toEqualTypeOf<'Posts/Index'>()
  expectTypeOf(page().props.posts).toEqualTypeOf<Post[]>()
  expectTypeOf(page().props.auth.user).toEqualTypeOf<{ name: string } | null>()
  expectTypeOf(page().props.errors).toExtend<Errors>()
  expectTypeOf(page().flash).toEqualTypeOf<Record<string, unknown>>()
  // @ts-expect-error: Posts/Index has no post prop
  void page().props.post
})

test('usePage() without a name is the union of the generated pages', () => {
  expectTypeOf(usePage()().component).toEqualTypeOf<'Posts/Index' | 'Posts/Show'>()
  // @ts-expect-error: not a generated page name
  usePage<'Nope'>()
})

@Component({ selector: 'test-posts-index', template: '' })
class PostsIndex {
  readonly posts = input.required<PageProps<'Posts/Index'>['posts']>()
}

test('page inputs take their types from PageProps', () => {
  expectTypeOf<PostsIndex['posts']>().toEqualTypeOf<InputSignal<Post[]>>()
})

test('useForm() is typed by its data', () => {
  const form = useForm({ title: '', tags: [] as string[] })
  expectTypeOf(form).toEqualTypeOf<InertiaForm<{ title: string; tags: string[] }>>()
  expectTypeOf(form.data.title).toEqualTypeOf<string>()
  expectTypeOf(form.errors.title).toEqualTypeOf<string | undefined>()
  expectTypeOf(form.processing).toEqualTypeOf<boolean>()
  form.setData('title', 'Hello')
  // @ts-expect-error: not a field of the form
  form.setData('nope', 1)
})

/** A form shape declared as an interface (no index signature). */
interface ProfileForm {
  name: string
  address: { city: string; zip: string | null }
}

test('useForm() takes an interface, and dotted keys are typed', () => {
  const form = useForm<ProfileForm>({ name: '', address: { city: '', zip: null } })
  expectTypeOf(form).toEqualTypeOf<InertiaForm<ProfileForm>>()
  form.setData('address.city', 'Paris')
  form.reset('address.zip')
  form.setError('address.city', 'Required')
  // @ts-expect-error: a dotted key takes that field's type
  form.setData('address.zip', 1)
  // @ts-expect-error: not a field of the form
  form.clearErrors('address.country')
})

test('createInertiaApp() resolves to the Angular application', () => {
  expectTypeOf(createInertiaApp).returns.toEqualTypeOf<Promise<ApplicationRef>>()
})
