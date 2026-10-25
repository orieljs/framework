import { describe, expect, test } from 'vitest'
import { fallbackInfo } from '../../src/Oriel/VSCode/core/fallback'
import { docs } from './fixture'

describe('fallbackInfo', () => {
  const info = fallbackInfo({
    root: '/app',
    version: '0.1.0-alpha.8',
    runtime: 'node',
    views: ['welcome.tsx', 'posts/index.tsx', 'components\\layouts\\app.tsx', 'README.md'],
    live: ['Counter.tsx', 'Posts/CreatePost.tsx', 'Posts/CreatePost.test.ts', 'types.d.ts'],
    env: 'APP_NAME=Blog\nDB_PASSWORD=hunter2\n# MAIL_HOST=smtp\n',
    example: 'APP_NAME=Oriel\nexport APP_DEBUG=true\nDB_PASSWORD=\nMAIL_FROM="hello@example.com"\n',
    docs,
  })

  test('views and Live components named from their files', () => {
    expect(info.views).toEqual([
      { name: 'components.layouts.app', file: 'resources/views/components/layouts/app.tsx' },
      { name: 'posts.index', file: 'resources/views/posts/index.tsx' },
      { name: 'welcome', file: 'resources/views/welcome.tsx' },
    ])
    expect(info.live).toEqual([
      { name: 'counter', file: 'app/Live/Counter.tsx', actions: [], properties: [] },
      { name: 'posts.create-post', file: 'app/Live/Posts/CreatePost.tsx', actions: [], properties: [] },
    ])
  })

  test("the rules from the installed docs, and env names with .env.example's values, never .env's", () => {
    expect(info.rules).toEqual([...docs.keys()].sort())
    expect(info.env).toEqual([
      { name: 'APP_DEBUG', inEnv: false, inExample: true, example: 'true' },
      { name: 'APP_NAME', inEnv: true, inExample: true, example: 'Oriel' },
      { name: 'DB_PASSWORD', inEnv: true, inExample: true, example: '' },
      { name: 'MAIL_FROM', inEnv: false, inExample: true, example: 'hello@example.com' },
    ])
    expect(JSON.stringify(info)).not.toContain('hunter2')
  })

  test('nothing that only running the app can tell', () => {
    expect(info).toMatchObject({ schema: 1, commands: [], routes: [], config: [], inertia: null })
    expect(info.oriel).toMatchObject({ version: '0.1.0-alpha.8', runtime: 'node', basePath: '/app' })
  })
})
