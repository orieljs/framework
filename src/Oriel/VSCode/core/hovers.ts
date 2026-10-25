import type { OrielContext } from './contexts'
import { DOCS_SITE } from './docs'
import type { IdeInfo } from './info'
import { actionName, DOCS_LINKS, liveComponent, propertyName, showValue } from './lookup'
import { ruleNames } from './rules'

/**
 * The hover for an Oriel string, as Markdown ending in a link to the docs; undefined for what the app doesn't have.
 * An env name shows .env.example's value and whether .env sets it, never .env's value. `file` is the document's
 * path relative to the app, with `/`.
 */
export function hoverFor(
  context: OrielContext,
  info: IdeInfo,
  docs: Map<string, { markdown: string; anchor: string }>,
  file: string,
): string | undefined {
  switch (context.kind) {
    case 'rule': {
      const doc = docs.get(context.segment)
      if (doc) return withLink(`**${context.segment}** (validation rule)\n\n${doc.markdown}`, `${DOCS_SITE}/validation#${doc.anchor}`)
      if (!ruleNames(info.rules).includes(context.segment)) return undefined
      return withLink(`**${context.segment}** (validation rule)`, `${DOCS_SITE}/validation#available-validation-rules`)
    }
    case 'config': {
      const entry = info.config.find((candidate) => candidate.key === context.text)
      if (!entry) return undefined
      const value = entry.value !== undefined ? `\`${showValue(entry.value)}\`` : `a ${entry.type}`
      const from = entry.file ? `, from \`${entry.file}\`` : ''
      return withLink(`**${entry.key}**: ${value} (${info.oriel.environment})${from}`, DOCS_LINKS.config)
    }
    case 'env': {
      const entry = info.env.find((candidate) => candidate.name === context.text)
      if (!entry) return undefined
      const lines = [`**${entry.name}**: ${entry.inEnv ? 'set in .env' : 'not set in .env'}`]
      if (entry.inExample) lines.push(entry.example === null || entry.example === '' ? '.env.example: empty' : `.env.example: \`${entry.example}\``)
      return withLink(lines.join('\n\n'), DOCS_LINKS.env)
    }
    case 'view': {
      const view = info.views.find((candidate) => candidate.name === context.text)
      return view && withLink(`**${view.name}** (view): \`${view.file}\``, DOCS_LINKS.view)
    }
    case 'inertia': {
      const page = info.inertia?.pages.find((candidate) => candidate.name === context.text)
      return page && withLink(`**${page.name}** (page): \`${page.file}\``, DOCS_LINKS.inertia)
    }
    case 'route': {
      const route = info.routes.find((candidate) => candidate.name === context.text)
      if (!route) return undefined
      const middleware = route.middleware.length > 0 ? route.middleware.join(', ') : 'none'
      return withLink(
        [`**${route.name}**: \`${route.method} /${route.uri.replace(/^\//, '')}\``, `Action: \`${route.action}\``, `Middleware: ${middleware}`].join('\n\n'),
        DOCS_LINKS.route,
      )
    }
    case 'live-action': {
      const component = liveComponent(info, file, context.component)
      const action = actionName(context.text)
      if (!component || !action || action.magic || !component.actions.includes(action.name)) return undefined
      return withLink(`**${action.name}()**: an action of the Live component \`${component.name}\` (\`${component.file}\`)`, DOCS_LINKS['live-action'])
    }
    case 'live-property': {
      const component = liveComponent(info, file, context.component)
      const property = propertyName(context.text)
      if (!component || !property || !component.properties.includes(property.name)) return undefined
      return withLink(`**${property.name}**: a public property of the Live component \`${component.name}\` (\`${component.file}\`)`, DOCS_LINKS['live-property'])
    }
  }
}

const withLink = (markdown: string, url: string) => `${markdown}\n\n[OrielJS docs](${url})`
