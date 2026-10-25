import type { OrielContext } from './contexts'
import type { IdeInfo } from './info'
import { liveComponent, showValue } from './lookup'
import { ruleNames } from './rules'

export interface Completion {
  label: string
  detail?: string
  documentation?: string
  insertText: string
  range: [number, number]
}

/** `dimensions:`'s keys, the one rule parameter with a fixed set of names; every other parameter is free text. */
const DIMENSIONS = ['min_width', 'max_width', 'min_height', 'max_height', 'width', 'height', 'ratio']

/**
 * What to offer in an Oriel string. `file` is the document's path relative to the app, with `/`. Route and page
 * names get nothing: TypeScript completes them from the generated types.
 */
export function completionsFor(
  context: OrielContext,
  info: IdeInfo,
  docs: Map<string, { markdown: string; anchor: string }>,
  file: string,
): Completion[] {
  switch (context.kind) {
    case 'rule': {
      if (context.parameter) {
        if (context.segment !== 'dimensions') return []
        const range = context.parameter.range
        return DIMENSIONS.map((key) => ({ label: key, detail: 'dimensions', insertText: `${key}=`, range }))
      }
      return ruleNames(info.rules).map((name) => ({
        label: name,
        detail: 'validation rule',
        documentation: docs.get(name)?.markdown,
        insertText: name,
        range: context.range,
      }))
    }
    case 'config': {
      const prefix = context.text.slice(0, context.text.lastIndexOf('.') + 1)
      return info.config
        .filter((entry) => entry.key.startsWith(prefix))
        .map((entry) => ({
          label: entry.key,
          detail: entry.value !== undefined ? showValue(entry.value) : (entry.file ?? entry.type),
          insertText: entry.key,
          range: context.range,
        }))
    }
    case 'env':
      return info.env.map((entry) => ({
        label: entry.name,
        detail: entry.example ?? undefined,
        documentation: entry.inEnv ? 'Set in .env' : 'Not set in .env',
        insertText: entry.name,
        range: context.range,
      }))
    case 'view':
      return info.views.map((view) => ({ label: view.name, detail: view.file, insertText: view.name, range: context.range }))
    case 'live-action':
    case 'live-property': {
      const component = liveComponent(info, file, context.component)
      if (!component) return []
      const names = context.kind === 'live-action' ? component.actions : component.properties
      return names.map((name) => ({ label: name, detail: component.name, insertText: name, range: context.range }))
    }
    case 'route':
    case 'inertia':
      return []
  }
}
