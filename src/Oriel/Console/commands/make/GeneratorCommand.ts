import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { Application } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { Command } from '../../Command'

function render(stub: string, replacements: Record<string, string>): string {
  return stub.replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) => replacements[key] ?? '')
}

/** Shared machinery for every make:* generator: resolves the target path, renders the stub, writes the file. */
export abstract class GeneratorCommand extends Command {
  /** Subpath under appPath(), e.g. 'Http/Controllers'. */
  protected abstract type(): string
  /** The stub template, with {{ placeholder }} tokens. */
  protected abstract stub(): string
  /** Appended to the class name if it isn't already there, e.g. 'Controller'. */
  protected suffix(): string {
    return ''
  }
  /** Extra {{ placeholder }} values beyond {{ class }}. */
  protected extraPlaceholders(_rawName: string): Record<string, string> {
    return {}
  }

  protected qualifyClass(rawName: string): { directories: string[]; className: string } {
    const segments = rawName
      .split('/')
      .filter(Boolean)
      .map((part) => Str.studly(part))
    const last = segments.pop()
    if (!last) throw new Error('A name is required.')
    const suffix = this.suffix()
    const className = suffix && !last.endsWith(suffix) ? `${last}${suffix}` : last
    return { directories: segments, className }
  }

  /** Where generated files are rooted. Overridden by seeders/factories, which live under database/. */
  protected root(subpath: string): string {
    return inject(Application).appPath(subpath)
  }

  /** The generated file's name, given its class name. Overridden by make:test for a `.test.ts` suffix. */
  protected fileName(className: string): string {
    return `${className}.ts`
  }

  protected targetPath(rawName: string): string {
    const { directories, className } = this.qualifyClass(rawName)
    return join(this.root(this.type()), ...directories, this.fileName(className))
  }

  /** The singular kind of file for messages, like Laravel's `$type`: 'Http/Controllers' -> 'Controller'. */
  protected kind(): string {
    return Str.ucfirst(Str.singular(this.type().split('/').pop()!))
  }

  /** The import specifier from the generated file to `target` (an absolute path without extension): './X', '../Y/X'. */
  protected importPath(rawName: string, target: string): string {
    const specifier = relative(dirname(this.targetPath(rawName)), target)
      .split(sep)
      .join('/')
    return specifier.startsWith('.') ? specifier : `./${specifier}`
  }

  override async handle(): Promise<number> {
    const rawName = this.argument('name') as string | undefined
    if (!rawName) {
      this.error('A name is required.')
      return 1
    }
    const target = this.targetPath(rawName)
    if (existsSync(target) && !this.option('force')) {
      this.error(`${this.kind()} already exists.`)
      return 1
    }
    const { className } = this.qualifyClass(rawName)
    const rendered = render(this.stub(), { class: className, ...this.extraPlaceholders(rawName) })
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, rendered, 'utf8')
    this.info(`${this.kind()} [${target}] created successfully.`)
    return 0
  }
}
