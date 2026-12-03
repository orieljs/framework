/**
 * Adds a provider to bootstrap/providers.ts, as Laravel's make:provider does to its bootstrap/providers.php: an
 * `import { X } from '<specifier>'` after the last import, and `X` at the end of the `export default [...]` list, on
 * one line or several as written. The source comes back unchanged when `X` is listed already, and undefined when it has
 * no such list. Appended, not sorted: the list is the order the providers register in.
 */
export function addProviderToBootstrap(source: string, className: string, specifier: string): string | undefined {
  const list = /export default \[([\s\S]*?)\]/.exec(source)
  if (list === null) return undefined
  const listed = list[1]!
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (listed.includes(className)) return source

  const inner = list[1]!
  let items: string
  if (!inner.includes('\n')) {
    items = listed.length === 0 ? className : `${inner.replace(/[\s,]*$/, '')}, ${className}`
  } else {
    const lines = inner.split('\n')
    const closing = lines.pop()!
    const indent = /^(\s*)\S/.exec(lines.find((line) => line.trim() !== '') ?? '')?.[1] ?? '  '
    while (lines.length > 0 && lines.at(-1)!.trim() === '') lines.pop()
    if (lines.length > 0 && !lines.at(-1)!.trimEnd().endsWith(',') && lines.at(-1)!.trim() !== '') lines[lines.length - 1] = `${lines.at(-1)!.trimEnd()},`
    items = [...lines, `${indent}${className},`, closing].join('\n')
  }
  const start = list.index + 'export default ['.length
  let updated = source.slice(0, start) + items + source.slice(start + inner.length)

  if (!new RegExp(`import\\s*\\{[^}]*\\b${className}\\b[^}]*\\}`).test(updated)) {
    const imports = [...updated.matchAll(/^import[\s\S]*?from\s+['"][^'"]+['"];?[^\S\n]*$/gm)]
    const line = `import { ${className} } from '${specifier}'`
    if (imports.length === 0) updated = `${line}\n\n${updated}`
    else {
      const last = imports.at(-1)!
      const end = last.index + last[0].length
      updated = `${updated.slice(0, end)}\n${line}${updated.slice(end)}`
    }
  }
  return updated
}
