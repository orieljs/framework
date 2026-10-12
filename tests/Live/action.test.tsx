import { Component, Live, LiveError, Locked } from '@orieljs/live'
import { describe, expect, test } from 'vitest'
import { LiveTest } from './support/LiveTest'

LiveTest.boot()

class Tags extends Component {
  names: string[] = []
  count = 0
  pinned: unknown = null

  rename(id: number, name: string): void {
    this.names.push(`${id}:${name}`)
  }

  increment(by = 1): void {
    this.count += by
  }

  pin(id: number, options: { tags: string[]; top: boolean } | null): void {
    this.pinned = [id, options]
  }

  refresh(): void {}

  @Locked
  purge(): void {}

  #forget(): void {}

  render() {
    return (
      <div>
        <button id="rename" o:click={this.$action(this.rename, 5, `It's "Live" </p>`)}>Rename</button>
        <button id="pin" o:click={this.$action(this.pin, 7, { tags: ['a'], top: true })}>Pin</button>
      </div>
    )
  }

  /** For the refusal test: a private method is never an action. */
  forget(): string {
    return this.$action(this.#forget)
  }
}

class Other extends Component {
  rename(): void {}

  render() {
    return '<div></div>'
  }
}

describe('$action()', () => {
  test('writes the method and its arguments as JSON; trailing undefined ones are left out, so defaults apply', () => {
    const tags = new Tags()
    expect(tags.$action(tags.refresh)).toBe('refresh')
    expect(tags.$action(tags.increment)).toBe('increment')
    expect(tags.$action(tags.increment, undefined)).toBe('increment')
    expect(tags.$action(tags.increment, 5)).toBe('increment(5)')
    expect(tags.$action(tags.rename, 5, 'Live')).toBe('rename(5, "Live")')
    expect(tags.$action(tags.pin, 7, null)).toBe('pin(7, null)')
    expect(tags.$action(tags.pin, 7, { tags: ['a', 'b'], top: false })).toBe('pin(7, {"tags":["a","b"],"top":false})')
  })

  test('renders into the attribute escaped, and the same arguments call the method', async () => {
    const component = await Live.test(Tags)
    component.assertSeeHtml(
      'o:click="rename(5, &quot;It&#039;s \\&quot;Live\\&quot; &lt;/p&gt;&quot;)"',
      'o:click="pin(7, {&quot;tags&quot;:[&quot;a&quot;],&quot;top&quot;:true})"',
    )
    ;(await component.call('rename', 5, `It's "Live" </p>`)).assertSet('names', [`5:It's "Live" </p>`])
  })

  test('refuses what the browser could never call: hooks, its own API, @Locked and private methods, other functions', () => {
    const tags = new Tags()
    const refused = (name: string) => `[${name}] is not an action of [Tags]: pass one of its public methods, as in this.$action(this.save).`
    expect(() => tags.$action(tags.render)).toThrow(new LiveError(refused('render')))
    expect(() => tags.$action(tags.validate, {})).toThrow(new LiveError(refused('validate')))
    expect(() => tags.$action(tags.purge)).toThrow(new LiveError(refused('purge')))
    expect(() => tags.forget()).toThrow(new LiveError(refused('#forget')))
    expect(() => tags.$action(tags.refresh.bind(tags))).toThrow(new LiveError(refused('bound refresh')))
    expect(() => tags.$action(new Other().rename)).toThrow(new LiveError(refused('rename')))
    expect(() => tags.$action(() => undefined)).toThrow(LiveError)
  })
})
