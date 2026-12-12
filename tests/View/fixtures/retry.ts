// Renders the view `late` from the folder in argv twice: before the module it imports exists, and after.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Factory, FileViewFinder } from '@orieljs/view'

const dir = process.argv[2]!
const views = new Factory(new FileViewFinder([dir]))
writeFileSync(join(dir, 'package.json'), '{ "type": "module" }')
writeFileSync(join(dir, 'late.ts'), "import { text } from './part.ts'\nexport default () => text\n")
const first = await views.make('late').render().then(
  () => 'rendered',
  () => 'failed',
)
writeFileSync(join(dir, 'part.ts'), "export const text = 'here'\n")
console.log(`${first}, then ${await views.make('late').render()}`)
