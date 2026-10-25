// The validation rules' docs, from the docs/validation.md the app's @orieljs/framework ships, so they match the
// version the app runs.

export const DOCS_SITE = 'https://orieljs.vercel.app/docs'

/**
 * Each rule's section of validation.md: the `#### name` headings under "Available validation rules", with the
 * section's Markdown (links pointed at the docs site) and the anchor the site gives the heading.
 */
export function ruleDocs(validationMd: string): Map<string, { markdown: string; anchor: string }> {
  const docs = new Map<string, { markdown: string; anchor: string }>()
  const used = new Map<string, number>()
  let inRules = false
  let current: { name: string; anchor: string; lines: string[] } | undefined
  let fence: string | undefined

  const finish = () => {
    if (current) docs.set(current.name, { anchor: current.anchor, markdown: siteLinks(current.lines.join('\n').trim()) })
    current = undefined
  }

  for (const line of validationMd.split(/\r?\n/)) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker && (fence === undefined || marker.startsWith(fence))) fence = fence === undefined ? marker.slice(0, 3) : undefined
    const heading = fence === undefined && !marker ? /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line) : null
    if (!heading) {
      current?.lines.push(line)
      continue
    }
    finish()
    const level = heading[1]!.length
    const text = headingText(heading[2]!)
    const anchor = slugify(text, used)
    if (level <= 2) inRules = level === 2 && text.toLowerCase() === 'available validation rules'
    else if (inRules && level === 4 && /^[a-z][a-z0-9_]*$/.test(text)) current = { name: text, anchor, lines: [] }
  }
  finish()
  return docs
}

/** A heading's text as the site renders it: links and code spans reduced to their text. */
const headingText = (markdown: string): string => markdown.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '')

/** The docs site's heading anchors (GitHub's): lower case, punctuation dropped, spaces as dashes; repeats get -1, -2. */
function slugify(text: string, used: Map<string, number>): string {
  const base = text.toLowerCase().trim().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-')
  const count = used.get(base) ?? 0
  used.set(base, count + 1)
  return count === 0 ? base : `${base}-${count}`
}

/** `(#size)` and `(filesystem.md#uploads)` as links to the site; other links stay as they are. */
function siteLinks(markdown: string): string {
  return markdown.replace(/\]\(([^)\s]+)\)/g, (whole, href: string) => {
    if (href.startsWith('#')) return `](${DOCS_SITE}/validation${href})`
    const page = /^(?:\.\/)?([a-z0-9-]+)\.md(#.*)?$/.exec(href)
    return page ? `](${DOCS_SITE}/${page[1]}${page[2] ?? ''})` : whole
  })
}

/** The pages of the docs' navigation.json (shipped with the framework), for **OrielJS: Open docs**. */
export function docsPages(navigationJson: string): Array<{ slug: string; title: string; section: string }> {
  try {
    const navigation = JSON.parse(navigationJson) as { sections?: Array<{ title: string; pages: Array<{ slug: string; title: string }> }> }
    return (navigation.sections ?? []).flatMap((section) => section.pages.map((page) => ({ slug: page.slug, title: page.title, section: section.title })))
  } catch {
    return []
  }
}
