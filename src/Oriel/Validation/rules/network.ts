import { lookup } from 'node:dns/promises'
import { isIP, isIPv4, isIPv6 } from 'node:net'
import type { BuiltinRule } from '../parse'

/** PHP's FILTER_VALIDATE_MAC: six pairs joined by one `-` or `:` throughout, or three groups of four joined by `.`. */
const MAC_RE = /^(?:[0-9a-f]{2}([-:])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}|[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})$/i

/** The lookup active_url asks, held in an object so a test can replace it. Not exported from the package. */
export const resolver = { lookup }

/**
 * Laravel's active_url: the URL's host has an address (an A or AAAA record). Asked of the system's resolver, so a name
 * the machine knows (localhost, /etc/hosts) counts too.
 */
async function hasAddress(value: unknown): Promise<boolean> {
  if (typeof value !== 'string') return false
  let host: string
  try {
    host = new URL(value).hostname
  } catch {
    return false
  }
  if (host === '') return false
  try {
    return (await resolver.lookup(host.replace(/^\[|\]$/g, ''), { all: true })).length > 0
  } catch {
    return false
  }
}

export const networkRules: Record<string, BuiltinRule> = {
  ip: { validate: (ctx) => typeof ctx.value === 'string' && isIP(ctx.value) !== 0, messageKey: () => 'ip' },
  ipv4: { validate: (ctx) => typeof ctx.value === 'string' && isIPv4(ctx.value), messageKey: () => 'ipv4' },
  ipv6: { validate: (ctx) => typeof ctx.value === 'string' && isIPv6(ctx.value), messageKey: () => 'ipv6' },
  mac_address: { validate: (ctx) => typeof ctx.value === 'string' && MAC_RE.test(ctx.value), messageKey: () => 'mac_address' },
  active_url: { validate: (ctx) => hasAddress(ctx.value), messageKey: () => 'active_url' },
}
