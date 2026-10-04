import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Str } from '@orieljs/support'

/** A component's Livewire name from its path under app/Live: Posts/CreatePost.tsx → posts.create-post. */
export function componentName(file: string): string {
  return file
    .replace(/\.(tsx|ts|jsx|js|mts|mjs)$/, '')
    .split(/[\\/]/)
    .map((segment) => Str.kebab(segment))
    .join('.')
}

/** A class's default name when it is mounted without being registered: CreatePost → create-post. */
export function defaultName(cls: object): string | undefined {
  const name = (cls as { name?: unknown }).name
  return typeof name === 'string' && name !== '' ? Str.kebab(name) : undefined
}

/** Component files under `directory` (recursive), relative paths with `/`. Test and declaration files are skipped. */
export function componentFiles(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(tsx|ts|jsx|js|mts|mjs)$/.test(file) && !/\.(test|spec|d)\.[^.]+$/.test(file))
    .map((file) => file.split(sep).join('/'))
    .sort()
}

/** Imports every component file under `directory` and returns [name, default export] pairs. */
export async function discover(directory: string): Promise<Array<[name: string, exported: unknown]>> {
  const found: Array<[string, unknown]> = []
  for (const file of componentFiles(directory)) {
    const module = (await import(/* @vite-ignore */ pathToFileURL(join(directory, file)).href)) as { default?: unknown }
    found.push([componentName(relative(directory, join(directory, file))), module.default])
  }
  return found
}
