import { ViewFactory as ViewFactoryToken, type View, type ViewFactory } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { renderContent, ViewFactoryUnavailableError } from '@orieljs/mail'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

class FakeView implements View {
  constructor(readonly name: string, private data: Record<string, unknown> = {}) {}
  with(key: string | Record<string, unknown>, value?: unknown): this {
    if (typeof key === 'string') this.data[key] = value
    else Object.assign(this.data, key)
    return this
  }
  async render(): Promise<string> {
    return `<rendered ${this.name} ${JSON.stringify(this.data)}>`
  }
  toHtml(): string {
    return ''
  }
}

class FakeViewFactory implements ViewFactory {
  make(name: string, data?: Record<string, unknown>): View {
    return new FakeView(name, data)
  }
  exists(): boolean {
    return true
  }
  share(): void {}
  composer(): void {}
  async renderToString(node: unknown): Promise<string> {
    return String(node)
  }
}

function boot() {
  const container = new Container()
  container.instance(ViewFactoryToken, new FakeViewFactory())
  Container.setInstance(container)
}

test('a view name is rendered through ViewFactory', async () => {
  boot()
  const rendered = await renderContent({ view: 'emails.welcome', with: { name: 'Ann' } })
  expect(rendered.html).toBe('<rendered emails.welcome {"name":"Ann"}>')
  expect(rendered.text).toBeUndefined()
})

test('a text view name is also rendered through ViewFactory', async () => {
  boot()
  const rendered = await renderContent({ text: 'emails.welcome-text', with: { name: 'Ann' } })
  expect(rendered.text).toBe('<rendered emails.welcome-text {"name":"Ann"}>')
})

test('htmlString is used as-is with no View involved', async () => {
  const rendered = await renderContent({ htmlString: '<p>Hi</p>' })
  expect(rendered.html).toBe('<p>Hi</p>')
})

test('textString is used as-is when there is no text view', async () => {
  const rendered = await renderContent({ htmlString: '<p>Hi</p>', textString: 'Hi' })
  expect(rendered).toEqual({ html: '<p>Hi</p>', text: 'Hi' })
})

test('a text view wins over textString', async () => {
  boot()
  const rendered = await renderContent({ text: 'emails.plain', textString: 'ignored' })
  expect(rendered.text).toBe('<rendered emails.plain {}>')
})

test('a view name with no ViewFactory bound throws ViewFactoryUnavailableError naming the view', async () => {
  await expect(renderContent({ view: 'emails.welcome' })).rejects.toThrow(ViewFactoryUnavailableError)
  await expect(renderContent({ view: 'emails.welcome' })).rejects.toThrow(/emails\.welcome/)
})

test('no view and no htmlString renders no html', async () => {
  expect(await renderContent({})).toEqual({ html: undefined, text: undefined })
})
