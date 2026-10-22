import { existsSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { parseSignature } from '@orieljs/console'
import type { Command } from '@orieljs/contracts'
import { parse } from 'dotenv'
import type { IdeCommand, IdeConfigEntry, IdeEnvEntry } from './types'

// The sections of `oriel ide:info`, each built from data the app already holds.

/** A key segment that may hold a secret: its value never leaves the app. */
const SECRET = /key|secret|password|token|credential|salt|private/i
/** A URL with credentials in it (postgres://user:password@host), under whatever key. */
const CREDENTIALS = /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]*@/i

const byName = <T extends { name: string }>(a: T, b: T) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
const posix = (path: string) => path.split(sep).join('/')

export function commandSection(all: Record<string, Command>): IdeCommand[] {
  return Object.entries(all)
    .map(([name, command]) => {
      const signature = parseSignature(command.signature)
      return { name, description: command.description, arguments: signature.arguments, options: signature.options }
    })
    .sort(byName)
}

/** Dotted keys, typed; arrays, functions and class instances are one entry each, never walked or serialized. */
export function configSection(all: Record<string, unknown>, configFiles: string[]): IdeConfigEntry[] {
  const entries: IdeConfigEntry[] = []
  const walk = (value: unknown, path: string[]): void => {
    const isPlain = typeof value === 'object' && value !== null && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value))
    if (isPlain && path.length > 0 && Object.keys(value).length === 0) return void entries.push(entry(path, 'object'))
    if (isPlain) {
      for (const [key, child] of Object.entries(value)) walk(child, [...path, key])
      return
    }
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value === 'function' ? 'function' : typeof value === 'object' ? 'object' : (typeof value as IdeConfigEntry['type'])
    const shown = ['string', 'number', 'boolean', 'null'].includes(type) && !path.some((segment) => SECRET.test(segment)) && !(typeof value === 'string' && CREDENTIALS.test(value))
    entries.push({ ...entry(path, type), ...(shown ? { value: value as string | number | boolean | null } : {}) })
  }
  const entry = (path: string[], type: IdeConfigEntry['type']): IdeConfigEntry => {
    const file = `config/${path[0]}.ts`
    return { key: path.join('.'), type, file: configFiles.includes(file) ? file : null }
  }
  walk(all, [])
  return entries.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
}

/** Every name in .env and .env.example; values only from .env.example. */
export function envSection(env: string | null, example: string | null): IdeEnvEntry[] {
  const set = env === null ? {} : parse(env)
  const documented = example === null ? {} : parse(example)
  const names = [...new Set([...Object.keys(set), ...Object.keys(documented)])].sort()
  return names.map((name) => ({ name, inEnv: name in set, inExample: name in documented, example: name in documented ? documented[name]! : null }))
}

/** Views as view() takes them ('posts.index', 'mail::message'); a name found twice is listed once, from the first path. */
export function viewSection(paths: string[], hints: Record<string, string[]>, extensions: string[], basePath: string): Array<{ name: string; file: string }> {
  const views = new Map<string, string>()
  const collect = (root: string, prefix: string) => {
    if (!existsSync(root)) return
    for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!item.isFile()) continue
      const extension = extensions.find((candidate) => item.name.endsWith(`.${candidate}`))
      if (extension === undefined) continue
      const file = join(item.parentPath, item.name)
      const name = prefix + posix(relative(root, file)).slice(0, -(extension.length + 1)).split('/').join('.')
      if (!views.has(name)) views.set(name, posix(relative(basePath, file)))
    }
  }
  for (const path of paths) collect(path, '')
  for (const [namespace, roots] of Object.entries(hints)) for (const root of roots) collect(root, `${namespace}::`)
  return [...views].map(([name, file]) => ({ name, file })).sort(byName)
}
