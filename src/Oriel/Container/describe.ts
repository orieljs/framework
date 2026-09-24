import type { Abstract } from '@orieljs/contracts'

export function describe(abstract: Abstract<unknown>): string {
  return typeof abstract === 'function' ? abstract.name || '<anonymous class>' : abstract.description
}
