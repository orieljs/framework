import { contextsIn } from './contexts'
import type { IdeInfo } from './info'
import { actionName, closest, liveComponent, propertyName } from './lookup'
import { ruleNames } from './rules'

export interface Warning {
  range: [number, number]
  message: string
  code: 'unknown-rule' | 'unknown-view' | 'unknown-action' | 'unknown-property'
}

/**
 * Oriel strings the app doesn't have: a rule (Oriel throws on it), a view, a Live component's action or property.
 * Config keys get none (they can be set at run time), nor an `o:` attribute outside a Live component. `fileName` is
 * the document's path relative to the app, with `/`. `fromApp` says `info` is ide:info's answer: what the files alone
 * give (a restricted workspace, an older framework) lacks the rules the app extends and its other view paths, so it
 * warns about nothing.
 */
export function diagnosticsFor(source: string, fileName: string, info: IdeInfo, fromApp = true): Warning[] {
  if (!fromApp) return []
  const warnings: Warning[] = []
  const rules = ruleNames(info.rules)
  const views = info.views.map((view) => view.name)
  for (const context of contextsIn(source, fileName)) {
    if (context.kind === 'rule' && !rules.includes(context.segment)) {
      warnings.push({ range: context.range, message: unknown('validation rule', context.segment, rules), code: 'unknown-rule' })
    } else if (context.kind === 'view' && context.text !== '' && !context.text.includes('::') && !views.includes(context.text)) {
      warnings.push({ range: context.range, message: unknown('view', context.text, views), code: 'unknown-view' })
    } else if (context.kind === 'live-action' || context.kind === 'live-property') {
      const component = liveComponent(info, fileName, context.component)
      if (!component) continue
      if (context.kind === 'live-action') {
        const action = actionName(context.text)
        if (!action || action.magic || component.actions.includes(action.name)) continue
        const start = context.range[0] + action.offset
        const message = unknown('action', action.name, component.actions, ` on the Live component ${component.name}`)
        warnings.push({ range: [start, start + action.name.length], message, code: 'unknown-action' })
      } else {
        const property = propertyName(context.text)
        if (!property || component.properties.includes(property.name)) continue
        const start = context.range[0] + property.offset
        const message = unknown('property', property.name, component.properties, ` on the Live component ${component.name}`)
        warnings.push({ range: [start, start + property.name.length], message, code: 'unknown-property' })
      }
    }
  }
  return warnings
}

/** `Unknown view "welcom". Did you mean "welcome"?` — the suggestion only when one is two edits away at most. */
function unknown(what: string, name: string, known: readonly string[], where = ''): string {
  const suggestion = closest(name, known)
  return `Unknown ${what} "${name}"${where}.${suggestion ? ` Did you mean "${suggestion}"?` : ''}`
}
