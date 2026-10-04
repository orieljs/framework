import { ConfigRepository, Encrypter, type LiveSnapshot, type LiveUpdateResponse } from '@orieljs/framework/contracts'
import { LiveComponentManager } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { Guarded, Hooks } from './support/components'
import { LiveTest, postUpdate } from './support/LiveTest'

const t = LiveTest.boot()

async function mounted(component: typeof Hooks | typeof Guarded): Promise<LiveSnapshot> {
  const manager = t.app.make(LiveComponentManager)
  return (await manager.mountComponent(component)).snapshot
}

beforeEach(() => void (Hooks.calls = []))

describe('signed snapshots', () => {
  test('a tampered snapshot is rejected with 403 and nothing is hydrated', async () => {
    const snapshot = await mounted(Hooks)
    Hooks.calls = []
    const response = await postUpdate(t, { snapshot: { ...snapshot, data: { ...snapshot.data, title: 'evil' } }, calls: [{ method: 'save' }] })
    response.assertStatus(403)
    expect(Hooks.calls).toEqual([])
  })

  test('a changed memo (another component name) is rejected', async () => {
    const snapshot = await mounted(Hooks)
    ;(await postUpdate(t, { snapshot: { ...snapshot, memo: { ...snapshot.memo, name: 'guarded' } } })).assertStatus(403)
  })

  test('a snapshot signed with another APP_KEY is rejected', async () => {
    const snapshot = await mounted(Hooks)
    t.app.make(ConfigRepository).set('app.key', 'base64:' + Buffer.alloc(32, 1).toString('base64'))
    t.app.forgetInstance(Encrypter)
    ;(await postUpdate(t, { snapshot })).assertStatus(403)
  })

  test('garbage snapshots and malformed bodies are rejected', async () => {
    ;(await postUpdate(t, { snapshot: 'not json' })).assertStatus(403)
    ;(await t.postJson('/oriel/live/update', { components: 'x' }, { 'X-Oriel-Live': 'true' })).assertStatus(400)
    ;(await t.postJson('/oriel/live/update', { components: [] })).assertStatus(400)
  })

  test('a snapshot too deeply nested to check is rejected with 403 and nothing is hydrated', async () => {
    const { memo, checksum } = await mounted(Hooks)
    Hooks.calls = []
    const depth = 20_000
    const snapshot = `{"data":{"title":${'['.repeat(depth)}${']'.repeat(depth)}},"memo":${JSON.stringify(memo)},"checksum":"${checksum}"}`
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertStatus(403)
    expect(Hooks.calls).toEqual([])
  })
})

describe('callable methods', () => {
  test('public methods of the component run', async () => {
    ;(await postUpdate(t, { snapshot: await mounted(Hooks), calls: [{ method: 'save' }] })).assertOk()
    expect(Hooks.calls).toContain('save')
  })

  for (const method of ['mount', 'boot', 'hydrate', 'dehydrate', 'updating', 'updatedItems', 'rendering', 'rendered', 'render', 'constructor', '_secret', 'destroy', 'upper', 'title', 'validate', 'reset', 'redirect', 'dispatch', 'skipRender', '__invoke', 'toString', 'hasOwnProperty', 'missing']) {
    test(`${method}() can't be called from the browser`, async () => {
      const snapshot = await mounted(Hooks)
      Hooks.calls = []
      const response = await postUpdate(t, { snapshot, calls: [{ method }] })
      response.assertStatus(403)
      expect(Hooks.calls.filter((call) => !['boot', 'hydrate'].includes(call))).toEqual([])
    })
  }
})

describe('updatable properties', () => {
  for (const path of ['id', '_internal', 'total', 'missing', '__proto__.polluted', 'price.constructor', 'constructor']) {
    test(`${path} can't be set from the browser`, async () => {
      ;(await postUpdate(t, { snapshot: await mounted(Guarded), updates: { [path]: 1 } })).assertStatus(403)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    })
  }

  test('$set and $toggle follow the same rules', async () => {
    const snapshot = await mounted(Guarded)
    ;(await postUpdate(t, { snapshot, calls: [{ method: '$set', params: ['id', 99] }] })).assertStatus(403)
    ;(await postUpdate(t, { snapshot, calls: [{ method: '$toggle', params: ['id'] }] })).assertStatus(403)
  })

  test('public properties and paths inside them can be set', async () => {
    const response = await postUpdate(t, { snapshot: await mounted(Hooks), updates: { title: 'b', 'items.0.name': 'uno' } })
    const data = JSON.parse((JSON.parse(response.content) as LiveUpdateResponse).components[0]!.snapshot).data
    expect(data.title).toBe('b')
    expect(data.items).toEqual([[[{ name: 'uno' }, { s: 'obj' }]], { s: 'arr' }])
  })

  for (const path of ['items.1000000000', 'items.4294967294', 'items.1000000000.name', 'items.2', 'items.x', 'items.01', 'items.-1', 'items.length']) {
    test(`${path} can't be set from the browser: an array path names an existing item or the next one`, async () => {
      ;(await postUpdate(t, { snapshot: await mounted(Hooks), updates: { [path]: 1 } })).assertStatus(403)
    })
  }

  test('an array path can append the next item', async () => {
    const response = await postUpdate(t, { snapshot: await mounted(Hooks), updates: { 'items.1': { name: 'two' }, 'items.2.name': 'three' } })
    response.assertOk()
    const data = JSON.parse((JSON.parse(response.content) as LiveUpdateResponse).components[0]!.snapshot).data
    expect(data.items).toEqual([[[{ name: 'one' }, { s: 'obj' }], [{ name: 'two' }, { s: 'obj' }], [{ name: 'three' }, { s: 'obj' }]], { s: 'arr' }])
  })

  test('the write checks the array again (an updating hook may have shortened it)', async () => {
    class Shrinking extends Hooks {
      override updating() {
        this.items = []
      }
    }
    for (const path of ['items.1', 'items.1.name']) {
      ;(await postUpdate(t, { snapshot: await mounted(Shrinking), updates: { [path]: 'x' } })).assertStatus(403)
    }
  })

  test('computed values are cached for one request', async () => {
    const response = await postUpdate(t, { snapshot: await mounted(Guarded), calls: [{ method: 'hits' }] })
    expect((JSON.parse(response.content) as LiveUpdateResponse).components[0]!.effects.returns).toEqual([1])
  })
})
