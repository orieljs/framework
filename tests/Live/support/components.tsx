import { Component, Computed, Live, Locked, On } from '@orieljs/live'

/** Records every lifecycle hook it runs, in order (static, so tests can read it after a request). */
export class Hooks extends Component {
  static calls: string[] = []
  title = 'a'
  items: Array<{ name: string }> = [{ name: 'one' }]

  boot() {
    Hooks.calls.push('boot')
  }
  mount(params: Record<string, unknown>) {
    Hooks.calls.push(`mount:${JSON.stringify(params)}`)
  }
  hydrate() {
    Hooks.calls.push('hydrate')
  }
  updating(name: string, value: unknown) {
    Hooks.calls.push(`updating:${name}=${String(value)}`)
  }
  updated(name: string, value: unknown) {
    Hooks.calls.push(`updated:${name}=${String(value)}`)
  }
  updatingTitle(value: unknown) {
    Hooks.calls.push(`updatingTitle=${String(value)}`)
  }
  updatedItems(value: unknown, key: string) {
    Hooks.calls.push(`updatedItems:${key}=${String(value)}`)
  }
  rendering() {
    Hooks.calls.push('rendering')
  }
  rendered(html: string) {
    Hooks.calls.push(`rendered:${html.length > 0}`)
  }
  dehydrate() {
    Hooks.calls.push('dehydrate')
  }
  save() {
    Hooks.calls.push('save')
  }
  _secret() {
    Hooks.calls.push('_secret')
  }
  @Locked
  destroy() {
    Hooks.calls.push('destroy')
  }
  get upper() {
    return this.title.toUpperCase()
  }
  render() {
    return <div>{this.title}</div>
  }
}

/** Locked, computed and private-looking state. */
export class Guarded extends Component {
  @Locked id = 7
  _internal = 'x'
  price = 2
  #hits = 0

  @Computed
  get total(): number {
    this.#hits++
    return this.price * 10
  }

  hits(): number {
    void this.total
    void this.total
    return this.#hits
  }

  render() {
    return <div>{this.total}</div>
  }
}

/** Listens to events (decorator and static fallback). */
export class Inbox extends Component {
  static override listeners = { 'mail-read': 'markRead' }
  messages: string[] = []

  @On('mail-received')
  receive({ subject }: { subject?: string }) {
    this.messages.push(String(subject))
  }

  markRead() {
    this.messages = []
  }

  notify() {
    this.dispatch('mail-received', { subject: 'Hi' }).to(Inbox)
    this.dispatch('refreshed').self()
  }

  render() {
    return <ul>{this.messages.map((message) => <li>{message}</li>)}</ul>
  }
}

/** A child shown by Parent. */
export class Child extends Component {
  label = ''
  render() {
    return <span>{this.label}</span>
  }
}

/** Renders one keyed child per item. */
export class Parent extends Component {
  items = ['a', 'b']

  add() {
    this.items.push('c')
  }

  render() {
    return (
      <section>
        {this.items.map((item) => (
          <Live component={Child} label={item} o:key={item} />
        ))}
      </section>
    )
  }
}

/** Children keyed by names Object.prototype also has (keys often come from data). */
export class OddKeys extends Component {
  labels = ['constructor', '__proto__', 'toString']

  render() {
    return (
      <section>
        {this.labels.map((label) => (
          <Live component={Child} label={label} o:key={label} />
        ))}
      </section>
    )
  }
}

/** Two root elements: not allowed. */
export class TwoRoots extends Component {
  render() {
    return '<div>a</div><div>b</div>'
  }
}

/** State Live can't keep. */
export class Unsupported extends Component {
  tags = new Map([['a', 1]])
  render() {
    return '<div></div>'
  }
}
