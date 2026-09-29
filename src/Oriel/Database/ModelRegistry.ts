import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Str } from '@orieljs/support'
import { Model } from './Eloquent/Model'

export interface RegisteredModel {
  name: string
  model: typeof Model
  /** The file it was discovered in (used by model:types for the module path). */
  file?: string
}

const MODEL_FILE = /^(?!.*\.d\.[mc]?ts$).+\.(ts|js|mts|mjs)$/

/**
 * The application's models, auto-discovered from app/Models: route model binding ({post} → Post), model:types,
 * and morphTo (through the ClassRegistry) look models up here by name.
 */
export class ModelRegistry {
  private readonly models = new Map<string, RegisteredModel>()

  /** Registers a model class (booting it, so static scope proxies such as Post.published() exist). */
  register(model: typeof Model, file?: string): RegisteredModel {
    const entry: RegisteredModel = { name: model.name, model, file }
    this.models.set(model.name, entry)
    model.bootIfNotBooted()
    return entry
  }

  /** Imports every file under `directory` and registers each exported Model subclass. */
  async discover(directory: string): Promise<RegisteredModel[]> {
    const found: RegisteredModel[] = []
    for (const file of listFiles(directory)) {
      const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
      for (const exported of Object.values(module)) {
        if (typeof exported === 'function' && exported.prototype instanceof Model && !this.models.has(exported.name)) {
          found.push(this.register(exported as typeof Model, file))
        }
      }
    }
    return found
  }

  /** A model by class name or route parameter name: 'Post', 'post', 'blog_post' and 'blogPost' find BlogPost. */
  get(name: string): RegisteredModel | undefined {
    return this.models.get(name) ?? this.models.get(Str.studly(name))
  }

  resolve(name: string): typeof Model | undefined {
    return this.get(name)?.model
  }

  has(name: string): boolean {
    return this.get(name) !== undefined
  }

  all(): RegisteredModel[] {
    return [...this.models.values()]
  }
}

function listFiles(directory: string): string[] {
  if (!existsSync(directory)) return []
  const files: string[] = []
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) files.push(...listFiles(path))
    else if (MODEL_FILE.test(entry)) files.push(path)
  }
  return files
}
