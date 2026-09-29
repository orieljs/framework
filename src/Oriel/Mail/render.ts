import { ViewFactory as ViewFactoryToken, type Content } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { ViewFactoryUnavailableError } from './errors'

export interface RenderedContent {
  html?: string
  text?: string
}

/**
 * Renders a Mailable's content() into transport-ready HTML/text. A `view`/`text` name is resolved through
 * ViewFactory (TSX); `htmlString`/`textString` are used as-is, with no View involved at all.
 */
export async function renderContent(content: Content): Promise<RenderedContent> {
  const html = content.view !== undefined ? await renderView(content.view, content.with) : content.htmlString
  const text = content.text !== undefined ? await renderView(content.text, content.with) : content.textString
  return { html, text }
}

async function renderView(view: string, data: Record<string, unknown> | undefined): Promise<string> {
  const container = currentContainer()
  if (!container?.bound(ViewFactoryToken)) throw new ViewFactoryUnavailableError(view)
  return container.make(ViewFactoryToken).make(view, data).render()
}
