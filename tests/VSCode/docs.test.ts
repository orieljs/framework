import { describe, expect, test } from 'vitest'
import { docsPages, ruleDocs } from '../../src/Oriel/VSCode/core/docs'

// From docs/validation.md: the start of the rules section and three of its rules.
const excerpt = `# Validation

## Available validation rules

The rules by what they check, then each rule in alphabetical order.

#### Booleans

[\`accepted\`](#accepted), [\`accepted_if\`](#accepted_if), [\`boolean\`](#boolean)

#### after_or_equal

\`after_or_equal:date\`: a date after or equal to the one given, read as \`after\` reads it.

#### max

\`max:value\`: a size of \`value\` or less, measured as [\`size\`](#size) measures it.

#### required

The field is there and not empty: not \`null\`, not text made only of spaces, not \`[]\` and not \`{}\`. \`0\` and \`false\`
pass. \`Rule.requiredIf(condition)\` requires the field when the condition, or the function you give, is true.

## Conditionally adding rules

#### sometimes_heading_outside

Not a rule section.
`

describe('ruleDocs', () => {
  test("reads each rule's section, with the anchor the docs site gives it", () => {
    const docs = ruleDocs(excerpt)
    expect([...docs.keys()]).toEqual(['after_or_equal', 'max', 'required'])
    expect(docs.get('after_or_equal')).toEqual({
      anchor: 'after_or_equal',
      markdown: '`after_or_equal:date`: a date after or equal to the one given, read as `after` reads it.',
    })
    expect(docs.get('required')?.markdown).toMatch(/^The field is there and not empty[\s\S]*is true\.$/)
  })

  test('links inside a section point at the docs site', () => {
    expect(ruleDocs(excerpt).get('max')?.markdown).toBe(
      '`max:value`: a size of `value` or less, measured as [`size`](https://orieljs.vercel.app/docs/validation#size) measures it.',
    )
    const other = ruleDocs('## Available validation rules\n\n#### file\n\nSee [storage](filesystem.md#uploads) and [the site](https://example.com).\n')
    expect(other.get('file')?.markdown).toBe('See [storage](https://orieljs.vercel.app/docs/filesystem#uploads) and [the site](https://example.com).')
  })

  test('anchors count every heading of the page, as the site does, and skip code blocks', () => {
    const page = '# Validation\n\n### Max\n\n```sh\n# max\n```\n\n## Available validation rules\n\n#### max\n\nAt most.\n'
    expect(ruleDocs(page).get('max')).toEqual({ anchor: 'max-1', markdown: 'At most.' })
  })
})

describe('docsPages', () => {
  test("the pages of the installed docs' navigation, with their sections", () => {
    const navigation = JSON.stringify({ sections: [{ title: 'Getting started', pages: [{ slug: 'installation', title: 'Installation' }] }, { title: 'Validation', pages: [{ slug: 'validation', title: 'Validation' }] }] })
    expect(docsPages(navigation)).toEqual([
      { slug: 'installation', title: 'Installation', section: 'Getting started' },
      { slug: 'validation', title: 'Validation', section: 'Validation' },
    ])
    expect(docsPages('not json')).toEqual([])
  })
})
