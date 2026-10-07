/** The seven starter kits and their layers (templates/<layer>), applied in this order. */
export const KITS = {
  react: ['base', 'web', 'inertia', 'react'],
  vue: ['base', 'web', 'inertia', 'vue'],
  svelte: ['base', 'web', 'inertia', 'svelte'],
  solid: ['base', 'web', 'inertia', 'solid'],
  angular: ['base', 'web', 'inertia', 'angular'],
  live: ['base', 'web', 'live'],
  api: ['base', 'api'],
} as const satisfies Record<string, readonly string[]>

export type Kit = keyof typeof KITS

export const KIT_NAMES = Object.keys(KITS) as Kit[]
