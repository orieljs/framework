import type { LiveUpdateResponse } from '@orieljs/framework/contracts'
import { LiveComponentManager, LiveError } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { Child, Hooks, Inbox, OddKeys, Parent, TwoRoots, Unsupported } from './support/components'
import { LiveTest, postUpdate, snapshotsOf } from './support/LiveTest'

const t = LiveTest.boot()
const manager = () => t.app.make(LiveComponentManager)
const reply = (content: string) => JSON.parse(content) as LiveUpdateResponse

beforeEach(() => void (Hooks.calls = []))

describe('hooks', () => {
  test('mount runs boot, mount (with the params), rendering, rendered and dehydrate', async () => {
    await manager().mountComponent(Hooks, { title: 'x' })
    expect(Hooks.calls).toEqual(['boot', 'mount:{"title":"x"}', 'rendering', 'rendered:true', 'dehydrate'])
  })

  test('params matching public properties are assigned before mount()', async () => {
    const { instance } = await manager().mountComponent(Hooks, { title: 'x', other: 1 })
    expect((instance as Hooks).title).toBe('x')
    expect(Object.hasOwn(instance, 'other')).toBe(false)
  })

  test('an update runs boot, hydrate, the updating/updated hooks (generic and per property), the call, render, dehydrate', async () => {
    const { snapshot } = await manager().mountComponent(Hooks)
    Hooks.calls = []
    await postUpdate(t, { snapshot, updates: { title: 'b', 'items.0.name': 'uno' }, calls: [{ method: 'save' }] })
    expect(Hooks.calls).toEqual([
      'boot',
      'hydrate',
      'updating:title=b',
      'updatingTitle=b',
      'updated:title=b',
      'updating:items.0.name=uno',
      'updated:items.0.name=uno',
      'updatedItems:0.name=uno',
      'save',
      'rendering',
      'rendered:true',
      'dehydrate',
    ])
  })
})

describe('rendering', () => {
  test('more than one root element is an error', async () => {
    await expect(manager().mountComponent(TwoRoots)).rejects.toThrow('Multiple root elements were detected for component [two-roots]')
  })

  test('state Live cannot keep is an error at dehydrate time', async () => {
    await expect(manager().mountComponent(Unsupported)).rejects.toThrow(LiveError)
    await expect(manager().mountComponent(Unsupported)).rejects.toThrow('Property [unsupported.tags] holds a [Map] instance')
  })

  test('skipRender() keeps the HTML out of the response', async () => {
    class Quiet extends Hooks {
      override save() {
        this.skipRender()
      }
    }
    const { snapshot } = await manager().mountComponent(Quiet)
    const [component] = reply((await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).content).components
    expect(component!.effects.html).toBeUndefined()
  })
})

describe('nested components', () => {
  test('children are mounted with their keys and recorded in memo.children', async () => {
    const { html, snapshot } = await manager().mountComponent(Parent)
    expect(Object.keys(snapshot.memo.children)).toEqual(['a', 'b'])
    expect(snapshot.memo.children.a![0]).toBe('span')
    const [, first, second] = snapshotsOf(html!)
    expect([first!.data, second!.data]).toEqual([{ label: 'a' }, { label: 'b' }])
  })

  test('on update, existing children render as placeholders and new ones are mounted', async () => {
    const { snapshot } = await manager().mountComponent(Parent)
    const [component] = reply((await postUpdate(t, { snapshot, calls: [{ method: 'add' }] })).content).components
    const html = component!.effects.html!
    const [, idA] = snapshot.memo.children.a!
    expect(html).toContain(`<span o:id="${idA}"></span>`)
    expect(snapshotsOf(html).map((child) => child.data)).toEqual([{ label: 'c' }])
    expect(Object.keys(JSON.parse(component!.snapshot).memo.children)).toEqual(['a', 'b', 'c'])
    expect(manager().nameOf(Child)).toBe('child')
  })

  test('children keyed like Object.prototype members are mounted, kept and re-rendered as placeholders', async () => {
    const keys = ['constructor', '__proto__', 'toString']
    const { html, snapshot } = await manager().mountComponent(OddKeys)
    expect(Object.keys(snapshot.memo.children)).toEqual(keys)
    expect(snapshotsOf(html!).slice(1).map((child) => child.data)).toEqual(keys.map((label) => ({ label })))
    const [component] = reply((await postUpdate(t, { snapshot, calls: [{ method: '$refresh' }] })).content).components
    for (const key of keys) expect(component!.effects.html).toContain(`<span o:id="${snapshot.memo.children[key]![1]}"></span>`)
    expect(snapshotsOf(component!.effects.html!)).toEqual([])
    expect(Object.keys(JSON.parse(component!.snapshot).memo.children)).toEqual(keys)
  })
})

describe('events', () => {
  test('listeners are announced in the first render effects', async () => {
    const { effects } = await manager().mountComponent(Inbox)
    expect(effects.listeners).toEqual(['mail-received', 'mail-read'])
  })

  test('dispatch() with to() and self()', async () => {
    const { snapshot } = await manager().mountComponent(Inbox)
    const [component] = reply((await postUpdate(t, { snapshot, calls: [{ method: 'notify' }] })).content).components
    expect(component!.effects.dispatches).toEqual([
      { name: 'mail-received', params: { subject: 'Hi' }, to: 'inbox' },
      { name: 'refreshed', params: {}, self: true },
    ])
  })

  test('__dispatch runs the listeners with the event params', async () => {
    const { snapshot } = await manager().mountComponent(Inbox)
    const received = reply((await postUpdate(t, { snapshot, calls: [{ method: '__dispatch', params: ['mail-received', { subject: 'Hello' }] }] })).content)
    const next = received.components[0]!.snapshot
    expect(JSON.parse(next).data.messages).toEqual([['Hello'], { s: 'arr' }])
    const read = reply((await postUpdate(t, { snapshot: next, calls: [{ method: '__dispatch', params: ['mail-read', {}] }] })).content)
    expect(JSON.parse(read.components[0]!.snapshot).data.messages).toEqual([[], { s: 'arr' }])
  })

  test('__dispatch of an event named like an Object.prototype member runs no listener', async () => {
    const { snapshot } = await manager().mountComponent(Inbox)
    for (const event of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const calls = [
        { method: '__dispatch', params: ['mail-received', { subject: 'Hello' }] },
        { method: '__dispatch', params: [event, {}] },
      ]
      const response = await postUpdate(t, { snapshot, calls })
      response.assertOk()
      expect(JSON.parse(reply(response.content).components[0]!.snapshot).data.messages, event).toEqual([['Hello'], { s: 'arr' }])
    }
  })
})
