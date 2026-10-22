import type { ArgumentDefinition, OptionDefinition } from '@orieljs/console'
import type { RouteListRow } from '@orieljs/http'

// What `oriel ide:info` prints: the app described for editors (the OrielJS extension for VS Code). Plain data only;
// every `file` is relative to `oriel.basePath`, with `/` separators. Raise `schema` on any change an editor must know.

export interface IdeCommand {
  name: string
  description: string
  arguments: ArgumentDefinition[]
  options: OptionDefinition[]
}

export interface IdeConfigEntry {
  key: string
  type: 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object' | 'function'
  /** Left out for anything but a string, number, boolean or null, and for keys that look secret. */
  value?: string | number | boolean | null
  file: string | null
}

export interface IdeEnvEntry {
  name: string
  inEnv: boolean
  inExample: boolean
  /** .env.example's value; .env's is never given. */
  example: string | null
}

export interface IdeInfo {
  schema: 1
  oriel: { version: string; runtime: 'node' | 'bun'; runtimeVersion: string; environment: string; basePath: string }
  commands: IdeCommand[]
  routes: RouteListRow[]
  config: IdeConfigEntry[]
  env: IdeEnvEntry[]
  views: Array<{ name: string; file: string }>
  live: Array<{ name: string; file: string; actions: string[]; properties: string[] }>
  rules: string[]
  inertia: { pages: Array<{ name: string; file: string }> } | null
}
