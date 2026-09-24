import type { Class, ClassRegistry as ClassRegistryContract } from '@orieljs/contracts'

export class ClassRegistry implements ClassRegistryContract {
  private readonly byName = new Map<string, Class<unknown>>()
  private readonly byClass = new Map<Class<unknown>, string>()

  register(cls: Class<unknown>, name: string = cls.name): string {
    const existingName = this.byClass.get(cls)
    if (existingName !== undefined) return existingName
    if (!name) throw new Error('Anonymous classes need an explicit name: registry.register(cls, "Some.Name")')
    const existing = this.byName.get(name)
    if (existing && existing !== cls) {
      throw new Error(`"${name}" is already registered to a different class. Pass an explicit name: register(cls, "Module.${name}")`)
    }
    this.byName.set(name, cls)
    this.byClass.set(cls, name)
    return name
  }

  nameOf(cls: Class<unknown>): string | undefined {
    return this.byClass.get(cls)
  }

  resolve<T = unknown>(name: string): Class<T> {
    const cls = this.byName.get(name)
    if (!cls) throw new Error(`No class registered as "${name}". Is it registered by its service provider?`)
    return cls as Class<T>
  }

  has(name: string): boolean {
    return this.byName.has(name)
  }
}
