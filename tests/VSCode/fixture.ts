import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ruleDocs } from '../../src/Oriel/VSCode/core/docs'
import type { IdeInfo } from '../../src/Oriel/VSCode/core/info'

/** `oriel ide:info` from a React kit app with a Live component, posts routes and pages, and a password in .env. */
export const info = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/info.json'), 'utf8')) as IdeInfo

/** The rule docs of this repository's docs/validation.md, as an app's installed framework ships them. */
export const docs = ruleDocs(readFileSync(join(import.meta.dirname, '../../docs/validation.md'), 'utf8'))

/** The files of that app the extension reads (config, routes, .env.example, views, pages, the Live component). */
export const app = join(import.meta.dirname, '../../src/Oriel/VSCode/test-integration/fixture-app')

export const read = (file: string): string | undefined => (existsSync(join(app, file)) ? readFileSync(join(app, file), 'utf8') : undefined)

/** The value of DB_PASSWORD in that app's .env, which nothing may ever show. */
export const SECRET = 'fixture-secret-value'
