import { InvalidRuleParameterError } from '../errors'
import type { BuiltinRule } from '../parse'

/** PHP's DateTimeZone region groups (timezone:Europe, …); timezone_identifiers_list(ALL) is these regions and UTC. */
const REGIONS = ['Africa', 'America', 'Antarctica', 'Arctic', 'Asia', 'Atlantic', 'Australia', 'Europe', 'Indian', 'Pacific']

/** Each segment of a zone name in its own case: `America/Argentina/Buenos_Aires`, `America/Port-au-Prince`. */
const ZONE_RE = /^[A-Z][A-Za-z_-]*(?:\/[A-Z][A-Za-z0-9_+-]*)+$/

/**
 * The old names ICU (and so Node's Intl and Intl.Locale's zone lists) still gives these zones, with their IANA names
 * (PHP's). Node reads `Asia/Kolkata` as `Asia/Calcutta`; Bun keeps whichever name it was given.
 */
const ICU_NAMES: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Godthab': 'America/Nuuk',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Rangoon': 'Asia/Yangon',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
}

/** The name the runtime reads the zone as (in its own case), or undefined when the runtime doesn't know the zone. */
function resolve(zone: string): string | undefined {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

/** The zone's IANA name as the runtime reads it, or undefined when the runtime doesn't know the zone. */
function canonical(zone: string): string | undefined {
  const name = resolve(zone)
  return name === undefined ? undefined : (ICU_NAMES[name] ?? name)
}

/**
 * Whether a zone the runtime knows is written in its own case, as PHP's strict in_array() needs (`Europe/London`, not
 * `Europe/LONDON`). Intl reads a name in any case and answers it in its own: the name itself (Bun always, Node for a
 * zone), or the old name in ICU_NAMES (Node's `Asia/Calcutta` for `Asia/Kolkata`). Node answers some links with the
 * zone they point to (`Europe/Belfast` → `Europe/London`), which says nothing of the link's case: those are checked by
 * their shape only, as before.
 */
function isInOwnCase(value: string, name: string): boolean {
  const lower = value.toLowerCase()
  for (const spelling of [name, ICU_NAMES[name]]) {
    if (spelling !== undefined && spelling.toLowerCase() === lower) return spelling === value
  }
  return true
}

/** The zones of a country, from the runtime's ICU data (Intl.Locale's getTimeZones(), timeZones before Node 23). */
function countryZones(country: string): string[] {
  const locale = new Intl.Locale(`und-${country.toUpperCase()}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] }
  return locale.getTimeZones?.() ?? locale.timeZones ?? []
}

const inRegion = (zone: string, region?: string): boolean =>
  zone === 'UTC' ? region === undefined || region === 'UTC' : ZONE_RE.test(zone) && (region === undefined ? REGIONS : [region]).includes(zone.split('/')[0]!)

/**
 * Laravel's timezone rule, against the runtime's IANA data instead of PHP's lists (Node and Bun ship different ICU
 * builds, and PHP's lists can't be read here):
 * - every group takes a name only in its own case (see isInOwnCase());
 * - `timezone` (`all`): a zone in one of PHP's regions, or UTC; Oriel can't tell a region's old link names
 *   (Asia/Calcutta) from its zones, so those pass too;
 * - `timezone:<region>`: a zone in that region (`timezone:Europe`), `timezone:utc` only UTC;
 * - `timezone:all_with_bc`: any name the runtime knows, links included (US/Eastern, Etc/GMT+5);
 * - `timezone:per_country,US`: a zone of that country.
 */
function isTimezone(value: unknown, group = 'all', country?: string): boolean {
  if (typeof value !== 'string') return false
  const resolved = resolve(value)
  if (resolved === undefined || !isInOwnCase(value, resolved)) return false
  const name = group.toLowerCase()
  if (name === 'all') return inRegion(value)
  if (name === 'all_with_bc') return /^[A-Z]/.test(value)
  if (name === 'per_country') {
    const zone = canonical(value)
    return inRegion(value) && countryZones(country ?? '').some((candidate) => canonical(candidate) === zone)
  }
  const region = name === 'utc' ? 'UTC' : REGIONS.find((candidate) => candidate.toLowerCase() === name)
  if (region === undefined) throw new InvalidRuleParameterError('timezone', group, 'expected all, all_with_bc, per_country, utc or a region such as Europe')
  return inRegion(value, region)
}

export const timezoneRules: Record<string, BuiltinRule> = {
  timezone: { validate: (ctx) => isTimezone(ctx.value, ctx.parameters[0], ctx.parameters[1]), messageKey: () => 'timezone' },
}
