import type { OrielContext } from './contexts'
import type { IdeInfo } from './info'
import { actionName, liveComponent, propertyName } from './lookup'

/** The files `route('…')` names are looked for in, in this order. */
const ROUTE_FILES = ['routes/web.ts', 'routes/api.ts', 'routes/console.ts', 'routes/channels.ts']

/**
 * Where an Oriel string is defined: a file relative to the app (with `/`) and an offset in it. `read` gives a file's
 * text (undefined when it doesn't exist); `file` is the document's own path.
 */
export function definitionFor(
  context: OrielContext,
  info: IdeInfo,
  read: (file: string) => string | undefined,
  file: string,
): { file: string; offset: number } | undefined {
  switch (context.kind) {
    case 'rule':
      return undefined
    case 'config': {
      const [first, ...path] = context.text.split('.')
      if (!first) return undefined
      const target = info.config.find((entry) => entry.key === context.text)?.file ?? `config/${first}.ts`
      const text = read(target)
      if (text === undefined) return undefined
      return { file: target, offset: propertyOffset(text, path) }
    }
    case 'env': {
      for (const target of ['.env.example', '.env']) {
        const text = read(target)
        const match = text === undefined ? null : new RegExp(`^[ \\t]*(?:export[ \\t]+)?${escape(context.text)}[ \\t]*=`, 'm').exec(text)
        if (match) return { file: target, offset: match.index + match[0].length - match[0].trimStart().length }
      }
      return undefined
    }
    case 'view': {
      const view = info.views.find((candidate) => candidate.name === context.text)
      return view && { file: view.file, offset: 0 }
    }
    case 'inertia': {
      const page = info.inertia?.pages.find((candidate) => candidate.name === context.text)
      return page && { file: page.file, offset: 0 }
    }
    case 'route': {
      if (!info.routes.some((route) => route.name === context.text)) return undefined
      // The full name first; then its last part, for a name a group's prefix completes (Route.name('posts.')).
      const last = context.text.split('.').at(-1)!
      for (const name of [context.text, last]) {
        for (const target of ROUTE_FILES) {
          const match = new RegExp(`\\bname\\(\\s*['"\`]${escape(name)}['"\`]\\s*\\)`).exec(read(target) ?? '')
          if (match) return { file: target, offset: match.index }
        }
      }
      return undefined
    }
    case 'live-action':
    case 'live-property': {
      const component = liveComponent(info, file, context.component)
      const member = context.kind === 'live-action' ? actionName(context.text) : propertyName(context.text)
      if (!component || !member || ('magic' in member && member.magic)) return undefined
      const text = read(component.file)
      if (text === undefined) return undefined
      const pattern =
        context.kind === 'live-action'
          ? new RegExp(`^[ \\t]*(?:(?:public|async|override)[ \\t]+)*(${escape(member.name)})[ \\t]*[(<]`, 'm')
          : new RegExp(`^[ \\t]*(?:(?:public|override|declare)[ \\t]+)*(${escape(member.name)})[ \\t]*[?!]?[ \\t]*[:=;]`, 'm')
      const match = pattern.exec(text)
      return match ? { file: component.file, offset: match.index + match[0].indexOf(match[1]!) } : undefined
    }
  }
}

/**
 * Where a key path's last property is written in a config file (`name` in `export default { name: … }`), each part
 * looked for after the one before; the start of the file when it can't be found.
 */
function propertyOffset(text: string, path: string[]): number {
  let from = 0
  let found = 0
  for (const key of path) {
    const match = new RegExp(`(?:^|[\\s{,])(['"]?)${escape(key)}\\1\\s*:`, 'g')
    match.lastIndex = from
    const result = match.exec(text)
    if (!result) return found
    found = result.index + result[0].length - result[0].trimStart().length
    from = result.index + result[0].length
  }
  return found
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
