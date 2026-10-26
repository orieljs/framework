import { describe, expect, test } from 'vitest'
import { contextAt, contextsIn, type OrielContext } from '../../src/Oriel/VSCode/core/contexts'

/** The context at the `‸` in `marked`, with the source it was found in (the marker taken out). */
function at(marked: string, fileName = 'app/Http/Controllers/PostController.ts'): { context: OrielContext | undefined; source: string } {
  const offset = marked.indexOf('‸')
  const source = marked.replace('‸', '')
  return { context: contextAt(source, fileName, offset), source }
}

/** What a context's range covers in its source. */
const covered = (source: string, context: OrielContext | undefined) => (context ? source.slice(context.range[0], context.range[1]) : undefined)

const IMPORTS = "import { Component, Config, FormRequest, Mailable, Validator, View, config, env, inertia, redirect, request, route, view } from '@orieljs/framework'\n"

describe('rule strings', () => {
  test("in a form request's rules(), after a |", () => {
    const { context, source } = at(`${IMPORTS}
export class PostRequest extends FormRequest {
  rules() {
    return { title: 'required|‸' } as const
  }
}`)
    expect(context).toEqual({ kind: 'rule', segment: '', range: expect.any(Array), parameter: null })
    expect(covered(source, context)).toBe('')
  })

  test('in an array item, with the cursor in the parameters', () => {
    const { context, source } = at(`${IMPORTS}
export class PostRequest extends FormRequest {
  async rules() {
    const user = await request().user()
    return { title: ['required', 'max:2‸55'], owner: [Rule.unique('users').ignore(user.id)] } as const
  }
}`)
    expect(context).toMatchObject({ kind: 'rule', segment: 'max', parameter: { text: '255' } })
    expect(covered(source, context)).toBe('max')
    const parameter = context?.kind === 'rule' ? context.parameter : null
    expect(parameter && source.slice(...parameter.range)).toBe('255')
  })

  test('in the parameters, the comma-separated one under the cursor', () => {
    const { context, source } = at(`${IMPORTS}const v = Validator.make(data, { avatar: 'image|dimensions:min_width=100,max‸' })`)
    expect(context).toMatchObject({ kind: 'rule', segment: 'dimensions', parameter: { text: 'max' } })
    const parameter = context?.kind === 'rule' ? context.parameter : null
    expect(parameter && source.slice(...parameter.range)).toBe('max')
  })

  test('in request().validate(), Validator.make() and a Live component\'s this.validate()', () => {
    expect(at(`${IMPORTS}export async function store() {\n  await request().validate({ title: 'requ‸ired|string' })\n}`).context).toMatchObject({ kind: 'rule', segment: 'required' })
    expect(at(`${IMPORTS}const v = Validator.make(data, { title: 'required|‸' })`).context).toMatchObject({ kind: 'rule', segment: '' })
    expect(
      at(`${IMPORTS}export class Posts extends Component {\n  async save() {\n    await this.validate({ title: '‸' })\n  }\n}`, 'app/Live/Posts.tsx').context,
    ).toMatchObject({ kind: 'rule', segment: '' })
  })

  test('the same object anywhere else, a rule in an unrelated array, or a key, is not a rule', () => {
    expect(at(`${IMPORTS}export function rules() {\n  return { title: 'required|‸' }\n}`).context).toBeUndefined()
    expect(at(`${IMPORTS}export class PostRequest {\n  rules() {\n    return { title: 'required|‸' }\n  }\n}`).context).toBeUndefined()
    expect(at(`${IMPORTS}const words = ['required', 'max‸']`).context).toBeUndefined()
    expect(at(`${IMPORTS}export async function store() {\n  await request().validate({ 'tit‸le': 'required' })\n}`).context).toBeUndefined()
    expect(at(`${IMPORTS}export async function store(other: { validate(rules: object): void }) {\n  other.validate({ title: 'required|‸' })\n}`).context).toBeUndefined()
  })
})

describe('config keys', () => {
  test('config() and each Config getter', () => {
    const { context, source } = at(`${IMPORTS}const name = config('app.‸')`)
    expect(context).toMatchObject({ kind: 'config', text: 'app.' })
    expect(covered(source, context)).toBe('app.')
    for (const getter of ['get', 'has', 'string', 'integer', 'float', 'boolean', 'array']) {
      expect(at(`${IMPORTS}const value = Config.${getter}('app.‸')`).context, getter).toMatchObject({ kind: 'config', text: 'app.' })
    }
  })

  test('through a namespace import, and while the string is still being typed', () => {
    expect(at(`import * as oriel from '@orieljs/framework'\nconst name = oriel.config('app.na‸')`).context).toMatchObject({ kind: 'config', text: 'app.na' })
    expect(at(`${IMPORTS}const name = config('app.‸`).context).toMatchObject({ kind: 'config', text: 'app.' })
  })

  test("a function called config that isn't Oriel's is not a config key", () => {
    expect(at(`function config(key: string) { return key }\nconst name = config('app.‸')`).context).toBeUndefined()
    expect(at(`import { config } from './config'\nconst name = config('app.‸')`).context).toBeUndefined()
  })
})

describe('env names, views, routes and pages', () => {
  test('env()', () => {
    expect(at(`${IMPORTS}const debug = env('APP_‸')`).context).toMatchObject({ kind: 'env', text: 'APP_' })
  })

  test('view(), View.make(), a Live layout and a mailable\'s views', () => {
    expect(at(`${IMPORTS}export const show = () => view('posts.‸')`).context).toMatchObject({ kind: 'view', text: 'posts.' })
    expect(at(`${IMPORTS}export const show = () => View.make('posts.sh‸ow')`).context).toMatchObject({ kind: 'view', text: 'posts.show' })
    expect(at(`${IMPORTS}export class Posts extends Component {\n  static layout = 'components.‸'\n}`, 'app/Live/Posts.tsx').context).toMatchObject({ kind: 'view', text: 'components.' })
    const mailable = (body: string) => at(`${IMPORTS}export class OrderShipped extends Mailable {\n${body}\n}`, 'app/Mail/OrderShipped.ts').context
    expect(mailable("  override async content() {\n    return { view: 'mail.order‸' }\n  }")).toMatchObject({ kind: 'view', text: 'mail.order' })
    expect(mailable("  override async content() {\n    return { view: 'mail.order', text: 'mail.order-text‸' }\n  }")).toMatchObject({ kind: 'view', text: 'mail.order-text' })
    expect(mailable("  build() {\n    return this.view('mail.‸')\n  }")).toMatchObject({ kind: 'view', text: 'mail.' })
  })

  test('a view method or property elsewhere is not a view', () => {
    expect(at(`${IMPORTS}export class PostPolicy {\n  check() {\n    return this.view('posts.‸')\n  }\n}`).context).toBeUndefined()
    expect(at(`${IMPORTS}declare const policy: { view(name: string): boolean }\npolicy.view('posts.‸')`).context).toBeUndefined()
    expect(at(`${IMPORTS}export class Report {\n  content() {\n    return { view: 'posts.‸' }\n  }\n}`).context).toBeUndefined()
    expect(at(`${IMPORTS}export class Posts {\n  static layout = 'components.‸'\n}`).context).toBeUndefined()
  })

  test('route(), redirect().route() and a Live component\'s this.redirectRoute()', () => {
    expect(at(`${IMPORTS}const url = route('posts.‸')`).context).toMatchObject({ kind: 'route', text: 'posts.' })
    expect(at(`${IMPORTS}export const store = () => redirect().route('posts.index‸')`).context).toMatchObject({ kind: 'route', text: 'posts.index' })
    expect(
      at(`${IMPORTS}export class Posts extends Component {\n  save() {\n    this.redirectRoute('posts.‸')\n  }\n}`, 'app/Live/Posts.tsx').context,
    ).toMatchObject({ kind: 'route', text: 'posts.' })
    expect(at(`${IMPORTS}declare const router: { route(name: string): void }\nrouter.route('posts.‸')`).context).toBeUndefined()
  })

  test('inertia()', () => {
    expect(at(`${IMPORTS}export const index = () => inertia('Posts/‸')`).context).toMatchObject({ kind: 'inertia', text: 'Posts/' })
  })

  test('a string that is merely an argument somewhere else is nothing', () => {
    expect(at(`${IMPORTS}console.log('app.‸')`).context).toBeUndefined()
    expect(at(`${IMPORTS}const name = config(\`app.\${'na‸'}\`)`).context).toBeUndefined()
  })
})

describe("Live's o: attributes", () => {
  const live = (jsx: string) =>
    at(`${IMPORTS}export class Posts extends Component {\n  title = ''\n  save() {}\n  render() {\n    return (\n      ${jsx}\n    )\n  }\n}`, 'app/Live/Posts.tsx')

  test('an event directive takes an action of the component around it', () => {
    const { context, source } = live('<button o:click="sa‸">Save</button>')
    expect(context).toEqual({ kind: 'live-action', text: 'sa', range: expect.any(Array), component: 'Posts' })
    expect(covered(source, context)).toBe('sa')
  })

  test('o:model takes a property', () => {
    expect(live('<input o:model="ti‸" />').context).toMatchObject({ kind: 'live-property', text: 'ti', component: 'Posts' })
    expect(live('<input o:model-live="ti‸" />').context).toMatchObject({ kind: 'live-property', text: 'ti' })
  })

  test('modifiers and durations, joined by - as TSX writes them', () => {
    expect(live('<a href="#" o:click-prevent="save‸">Save</a>').context).toMatchObject({ kind: 'live-action', text: 'save' })
    expect(live('<input o:keydown-enter="save‸" />').context).toMatchObject({ kind: 'live-action', text: 'save' })
    expect(live('<div o:poll-5s="refresh‸" />').context).toMatchObject({ kind: 'live-action', text: 'refresh' })
  })

  test('outside a Live component the attribute is still one, with no component', () => {
    expect(at(`export default function Card() {\n  return <button o:click="sa‸">Save</button>\n}`, 'resources/views/card.tsx').context).toMatchObject({
      kind: 'live-action',
      text: 'sa',
      component: null,
    })
    expect(at(`export class Card {\n  render() {\n    return <button o:click="sa‸">Save</button>\n  }\n}`, 'resources/views/card.tsx').context).toMatchObject({
      kind: 'live-action',
      component: null,
    })
  })

  test('in a component made with a mixin, as WithPagination(Component) and WithFileUploads(Component) write it', () => {
    const IMPORTS_MIXINS = "import { Component, WithFileUploads, WithPagination } from '@orieljs/framework'\n"
    const mixed = (heritage: string) =>
      at(`${IMPORTS_MIXINS}export default class Tags extends ${heritage} {\n  render() {\n    return <button o:click="de‸">Delete</button>\n  }\n}`, 'app/Live/Admin/Tags.tsx').context
    expect(mixed('WithPagination(Component)')).toMatchObject({ kind: 'live-action', text: 'de', component: 'Tags' })
    expect(mixed('WithFileUploads(WithPagination(Component))')).toMatchObject({ kind: 'live-action', component: 'Tags' })
    expect(
      at(`${IMPORTS_MIXINS}export default class Tags extends WithPagination(Component) {\n  async save() {\n    await this.validate({ name: 'required|‸' })\n  }\n}`, 'app/Live/Admin/Tags.tsx').context,
    ).toMatchObject({ kind: 'rule', segment: '' })
  })

  test('other attributes and the directives that take no action or property are nothing', () => {
    expect(live('<button onclick="sa‸">Save</button>').context).toBeUndefined()
    expect(live('<div o:loading-class="opacity-‸50" />').context).toBeUndefined()
    expect(live('<div o:key="row-‸1" />').context).toBeUndefined()
    expect(live('<button o:confirm="Delete‸ this?" />').context).toBeUndefined()
  })
})

describe('contextsIn', () => {
  test('every Oriel string of a file, in source order', () => {
    const source = `${IMPORTS}
export class PostRequest extends FormRequest {
  rules() {
    return { title: 'required', body: ['string'], tags: 'array' } as const
  }
}
export const name = config('app.name')
`
    expect(contextsIn(source, 'app/Http/Requests/PostRequest.ts').map((context) => [context.kind, covered(source, context)])).toEqual([
      ['rule', 'required'],
      ['rule', 'string'],
      ['rule', 'array'],
      ['config', 'app.name'],
    ])
  })

  test('one context for each rule of a rule string', () => {
    const source = `${IMPORTS}export const v = Validator.make(data, { title: 'required|max:255' })`
    expect(contextsIn(source, 'app/x.ts').map((context) => covered(source, context))).toEqual(['required', 'max'])
  })
})
