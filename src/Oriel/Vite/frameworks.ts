import type { Plugin, PluginOption } from 'vite'

export type Framework = 'react' | 'vue' | 'svelte' | 'solid' | 'angular'

/** The Vite plugin package behind each `framework` option, and the version the starter kits pin. */
export const FRAMEWORK_PLUGINS: Record<Framework, { package: string; version: string }> = {
  react: { package: '@vitejs/plugin-react', version: '6.1.1' },
  vue: { package: '@vitejs/plugin-vue', version: '6.0.9' },
  svelte: { package: '@sveltejs/vite-plugin-svelte', version: '7.3.1' },
  solid: { package: 'vite-plugin-solid', version: '2.11.14' },
  angular: { package: '@analogjs/vite-plugin-angular', version: '2.7.5' },
}

/** A framework plugin that isn't installed in the app. */
export class FrameworkPluginError extends Error {
  override readonly name = 'FrameworkPluginError'
}

type Factory = (options?: Record<string, unknown>) => PluginOption

/** Each import is spelled out so bundlers and the dependency check can see it. */
async function load(framework: Framework): Promise<Factory> {
  switch (framework) {
    case 'react':
      return (await import('@vitejs/plugin-react')).default as Factory
    case 'vue':
      return (await import('@vitejs/plugin-vue')).default as Factory
    case 'svelte':
      return (await import('@sveltejs/vite-plugin-svelte')).svelte as Factory
    case 'solid':
      return (await import('vite-plugin-solid')).default as Factory
    case 'angular':
      return (await import('@analogjs/vite-plugin-angular')).default as Factory
  }
}

/** Flattens what a plugin factory returns (a plugin, an array, promises of either) into plugins. */
async function flatten(option: PluginOption): Promise<Plugin[]> {
  const value = await option
  if (Array.isArray(value)) return (await Promise.all(value.map(flatten))).flat()
  return value === null || value === undefined || value === false ? [] : [value as Plugin]
}

/** The framework's own Vite plugins, created with `options` (Solid gets SSR support unless told otherwise). */
export async function frameworkPlugin(framework: Framework, options: Record<string, unknown> = {}): Promise<Plugin[]> {
  const plugin = FRAMEWORK_PLUGINS[framework]
  if (plugin === undefined) throw new FrameworkPluginError(`Unknown framework [${String(framework)}]: use react, vue, svelte, solid or angular.`)
  let factory: Factory
  try {
    factory = await load(framework)
  } catch (error) {
    throw new FrameworkPluginError(
      `The ${framework} framework needs ${plugin.package}: install it with \`npm install -D ${plugin.package}@${plugin.version}\`` +
        (framework === 'angular' ? ' (and @angular/build).' : '.') +
        ` (${error instanceof Error ? error.message : String(error)})`,
    )
  }
  return flatten(factory(framework === 'solid' ? { ssr: true, ...options } : options))
}
