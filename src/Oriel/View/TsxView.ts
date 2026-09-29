import type { View } from '@orieljs/contracts'
import { createElement, type Component } from './Element'
import { ViewRenderError } from './errors'
import { renderToString } from './render'

/** What TsxView needs from its factory. */
export interface ViewEnvironment {
  getShared(): Record<string, unknown>
  callComposer(view: View): Promise<void>
  load(path: string, name: string): Promise<Component>
}

/**
 * One view: its name, file and data. render() runs the composers, imports the file and renders its default
 * export with { ...shared, ...data } as props. toHtml() returns the HTML of the last render().
 */
export class TsxView implements View {
  private data: Record<string, unknown>
  private html: string | undefined

  constructor(
    private readonly environment: ViewEnvironment,
    readonly name: string,
    readonly path: string,
    data: Record<string, unknown> = {},
  ) {
    this.data = { ...data }
  }

  with(key: string | Record<string, unknown>, value?: unknown): this {
    if (typeof key === 'string') this.data[key] = value
    else Object.assign(this.data, key)
    return this
  }

  /** The view's own data (Laravel's getData()). */
  getData(): Record<string, unknown> {
    return { ...this.data }
  }

  /** Shared data overlaid with the view's data: exactly the props the component receives. */
  gatherData(): Record<string, unknown> {
    return { ...this.environment.getShared(), ...this.data }
  }

  async render(): Promise<string> {
    await this.environment.callComposer(this)
    const component = await this.environment.load(this.path, this.name)
    this.html = await renderToString(createElement(component as Component<never>, this.gatherData()))
    return this.html
  }

  toHtml(): string {
    if (this.html === undefined) {
      throw new ViewRenderError(`View [${this.name}] has not been rendered: await view.render() before toHtml().`)
    }
    return this.html
  }
}
