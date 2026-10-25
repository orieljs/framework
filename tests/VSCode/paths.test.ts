import { describe, expect, test } from 'vitest'
import { liveNameFromPath, viewNameFromPath } from '../../src/Oriel/VSCode/core/paths'

describe('viewNameFromPath', () => {
  test('folders become dots and the extension goes, with either separator', () => {
    expect(viewNameFromPath('welcome.tsx')).toBe('welcome')
    expect(viewNameFromPath('posts/index.tsx')).toBe('posts.index')
    expect(viewNameFromPath('posts\\index.tsx')).toBe('posts.index')
    expect(viewNameFromPath('components/layouts/app.ts')).toBe('components.layouts.app')
  })
})

describe('liveNameFromPath', () => {
  test("names a component as Live's componentName does: kebab-case segments joined by dots", () => {
    expect(liveNameFromPath('Counter.tsx')).toBe('counter')
    expect(liveNameFromPath('Posts/CreatePost.tsx')).toBe('posts.create-post')
    expect(liveNameFromPath('Admin\\Posts.tsx')).toBe('admin.posts')
    expect(liveNameFromPath('HTTPStatus.ts')).toBe('http-status')
  })
})
