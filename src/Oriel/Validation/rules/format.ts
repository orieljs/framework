import { Arr, Str } from '@orieljs/support'
import type { BuiltinRule, RuleContext } from '../parse'
import { InvalidRuleParameterError } from '../errors'
import { displayName } from './dependent'

/** voku/portable-ascii's is_ascii(), which Laravel's ascii rule uses: printable ASCII, tab, line feed, carriage return (and 0x10, 0x13). */
const ASCII_RE = /^[\x09\x10\x13\x0A\x0D\x20-\x7E]*$/
const HEX_COLOR_RE = /^#(?:(?:[0-9a-f]{3}){1,2}|(?:[0-9a-f]{4}){1,2})$/i
/** Laravel's alpha rules: letters and marks of any script (`\pL\pM`), with numbers (`\pN`), with `_` and `-`. */
const ALPHA_RE = /^[\p{L}\p{M}]+$/u
const ALPHA_NUM_RE = /^[\p{L}\p{M}\p{N}]+$/u
const ALPHA_DASH_RE = /^[\p{L}\p{M}\p{N}_-]+$/u
/** Their `:ascii` forms. */
const ASCII_ALPHA_RE = /^[A-Za-z]+$/
const ASCII_ALPHA_NUM_RE = /^[A-Za-z0-9]+$/
const ASCII_ALPHA_DASH_RE = /^[A-Za-z0-9_-]+$/

/** A string the rule's pattern matches: its `:ascii` one when that's the parameter. */
const alphaRule = (unicode: RegExp, ascii: RegExp) => (ctx: RuleContext) =>
  typeof ctx.value === 'string' && (ctx.parameters[0] === 'ascii' ? ascii : unicode).test(ctx.value)

/**
 * `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, checked in one pass instead of with that pattern (which backtracks quadratically on
 * an address with many dots): one `@` with text before it, no whitespace, and a dot in the domain that is neither its
 * first nor its last character.
 */
function isEmail(value: string): boolean {
  const at = value.indexOf('@')
  if (at < 1 || value.includes('@', at + 1) || /\s/.test(value)) return false
  return value.slice(at + 2, -1).includes('.')
}

/** Laravel's Str::isUuid($value, $version): any version, or the one named (1–8, `nil`/`0`, `max`). */
function isUuid(value: unknown, version: string | undefined): boolean {
  if (!Str.isUuid(value)) return false
  if (version === undefined) return true
  const hex = value.replaceAll('-', '').toLowerCase()
  if (version === 'nil' || version === '0') return /^0+$/.test(hex)
  if (version === 'max') return /^f+$/.test(hex)
  // A numbered version also needs the RFC 4122 variant (the 17th digit 8, 9, a or b), as ramsey/uuid's getVersion() does.
  return !/^0+$|^f+$/.test(hex) && hex[12] === version && '89ab'.includes(hex[16]!)
}

/** Str::isUrl()'s default schemes (Laravel 12), a regex alternation as Laravel writes it. */
const URL_PROTOCOLS =
  'aaa|aaas|about|acap|acct|acd|acr|adiumxtra|adt|afp|afs|aim|amss|android|appdata|apt|ark|attachment|' +
  'aw|barion|beshare|bitcoin|bitcoincash|blob|bolo|browserext|calculator|callto|cap|cast|casts|chrome|' +
  'chrome-extension|cid|coap|coap\\+tcp|coap\\+ws|coaps|coaps\\+tcp|coaps\\+ws|com-eventbrite-attendee|' +
  'content|conti|crid|cvs|dab|data|dav|diaspora|dict|did|dis|dlna-playcontainer|dlna-playsingle|dns|' +
  'dntp|dpp|drm|drop|dtn|dvb|ed2k|elsi|example|facetime|fax|feed|feedready|file|filesystem|finger|' +
  'first-run-pen-experience|fish|fm|ftp|fuchsia-pkg|geo|gg|git|gizmoproject|go|gopher|graph|gtalk|h323|' +
  'ham|hcap|hcp|http|https|hxxp|hxxps|hydrazone|iax|icap|icon|im|imap|info|iotdisco|ipn|ipp|ipps|irc|' +
  'irc6|ircs|iris|iris\\.beep|iris\\.lwz|iris\\.xpc|iris\\.xpcs|isostore|itms|jabber|jar|jms|keyparc|lastfm|' +
  'ldap|ldaps|leaptofrogans|lorawan|lvlt|magnet|mailserver|mailto|maps|market|message|mid|mms|modem|' +
  'mongodb|moz|ms-access|ms-browser-extension|ms-calculator|ms-drive-to|ms-enrollment|ms-excel|' +
  'ms-eyecontrolspeech|ms-gamebarservices|ms-gamingoverlay|ms-getoffice|ms-help|ms-infopath|ms-inputapp|' +
  'ms-lockscreencomponent-config|ms-media-stream-id|ms-mixedrealitycapture|ms-mobileplans|ms-officeapp|' +
  'ms-people|ms-project|ms-powerpoint|ms-publisher|ms-restoretabcompanion|ms-screenclip|ms-screensketch|' +
  'ms-search|ms-search-repair|ms-secondary-screen-controller|ms-secondary-screen-setup|ms-settings|' +
  'ms-settings-airplanemode|ms-settings-bluetooth|ms-settings-camera|ms-settings-cellular|' +
  'ms-settings-cloudstorage|ms-settings-connectabledevices|ms-settings-displays-topology|' +
  'ms-settings-emailandaccounts|ms-settings-language|ms-settings-location|ms-settings-lock|' +
  'ms-settings-nfctransactions|ms-settings-notifications|ms-settings-power|ms-settings-privacy|' +
  'ms-settings-proximity|ms-settings-screenrotation|ms-settings-wifi|ms-settings-workplace|ms-spd|' +
  'ms-sttoverlay|ms-transit-to|ms-useractivityset|ms-virtualtouchpad|ms-visio|ms-walk-to|ms-whiteboard|' +
  'ms-whiteboard-cmd|ms-word|msnim|msrp|msrps|mss|mtqp|mumble|mupdate|mvn|news|nfs|ni|nih|nntp|notes|' +
  'ocf|oid|onenote|onenote-cmd|opaquelocktoken|openpgp4fpr|pack|palm|paparazzi|payto|pkcs11|platform|' +
  'pop|pres|prospero|proxy|pwid|psyc|pttp|qb|query|redis|rediss|reload|res|resource|rmi|rsync|rtmfp|' +
  'rtmp|rtsp|rtsps|rtspu|s3|secondlife|service|session|sftp|sgn|shttp|sieve|simpleledger|sip|sips|skype|' +
  'smb|sms|smtp|snews|snmp|soap\\.beep|soap\\.beeps|soldat|spiffe|spotify|ssh|steam|stun|stuns|submit|svn|' +
  'tag|teamspeak|tel|teliaeid|telnet|tftp|tg|things|thismessage|tip|tn3270|tool|ts3server|turn|turns|tv|' +
  'udp|unreal|urn|ut2004|v-event|vemmi|ventrilo|videotex|vnc|view-source|wais|webcal|wpid|ws|wss|wtai|' +
  'wyciwyg|xcon|xcon-userid|xfire|xmlrpc\\.beep|xmlrpc\\.beeps|xmpp|xri|ymsgr|z39\\.50|z39\\.50r|z39\\.50s'

/** RFC 3986's IPv6address, as Str::isUrl() writes it: h16 groups, `::`, and an IPv4 address in the last 32 bits. */
const H16 = '[0-9a-f]{1,4}'
const OCTET = '(?:25[0-5]|(?:[1-9]|1[0-9]|2[0-4])?[0-9])'
const LS32 = `(?:${H16}:${H16}|(?:${OCTET}\\.){3}${OCTET})`
const IPV6 = [
  `(?:${H16}:){6}${LS32}`,
  `::(?:${H16}:){5}${LS32}`,
  `(?:${H16})?::(?:${H16}:){4}${LS32}`,
  `(?:(?:${H16}:){0,1}${H16})?::(?:${H16}:){3}${LS32}`,
  `(?:(?:${H16}:){0,2}${H16})?::(?:${H16}:){2}${LS32}`,
  `(?:(?:${H16}:){0,3}${H16})?::${H16}:${LS32}`,
  `(?:(?:${H16}:){0,4}${H16})?::${LS32}`,
  `(?:(?:${H16}:){0,5}${H16})?::${H16}`,
  `(?:(?:${H16}:){0,6}${H16})?::`,
].join('|')

const URL_USER = '(?:[_.\\p{L}\\p{N}-]|%[0-9A-Fa-f]{2})+'

/**
 * Laravel's domain name, `([\pL\pN\pS\-\_\.])+(\.?([\pL\pN]|xn\-\-[\pL\pN-]+)+\.?)`, written so it can't backtrack
 * exponentially (JS has no backtrack limit; PCRE stops and returns false). It is the same set of strings: a run of
 * letters, numbers, symbols, `-`, `_` and `.` (taken whole, since nothing after the host can continue it) that ends in a
 * letter or number, or in an `xn--` label, either followed by one optional dot, with at least one character before.
 */
const URL_DOMAIN =
  '(?=(?<domain>[\\p{L}\\p{N}\\p{S}\\-_.]+))\\k<domain>' +
  '(?<=[\\p{L}\\p{N}\\p{S}\\-_.](?:[\\p{L}\\p{N}]|xn--[\\p{L}\\p{N}-]+)\\.?)'

/**
 * Str::isUrl()'s pattern (derived from Symfony's UrlValidator 5.0.7, (c) Fabien Potencier), with PCRE's `ixu` as JS's
 * `iu`: PHP's `u` also turns on Unicode `\d`, so `\d` is `\p{Nd}`, and PCRE's `$` also matches before a final line feed.
 */
function urlPattern(protocols: string): RegExp {
  return new RegExp(
    `^(?:${protocols})://` +
      `(?:(?:${URL_USER}:)?${URL_USER}@)?` +
      `(?:${URL_DOMAIN}|\\p{Nd}{1,3}\\.\\p{Nd}{1,3}\\.\\p{Nd}{1,3}\\.\\p{Nd}{1,3}|\\[(?:${IPV6})\\])` +
      '(?::[0-9]+)?' +
      "(?:/(?:[\\p{L}\\p{N}\\-._~!$&'()*+,;=:@]|%[0-9A-Fa-f]{2})*)*" +
      "(?:\\?(?:[\\p{L}\\p{N}\\-._~!$&'\\[\\]()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?" +
      "(?:#(?:[\\p{L}\\p{N}\\-._~!$&'()*+,;=:@/?]|%[0-9A-Fa-f]{2})*)?" +
      '\\n?$',
    'iu',
  )
}

const URL_RE = urlPattern(URL_PROTOCOLS)
const urlPatterns = new Map<string, RegExp>()

/**
 * Laravel's url rule (Str::isUrl): one of Laravel's schemes followed by `://`, an optional `user:password@`, a host (a
 * domain name, which may hold letters of any script, an IPv4 address or a bracketed IPv6 address), an optional port,
 * then a path, query and fragment of URL characters and `%` escapes only. So `javascript:` and `mailto:` fail, and so
 * do spaces, quotes, `<`, `\` and bad escapes. `url:http,https` names the schemes allowed instead (case-insensitive,
 * written into the pattern as Laravel does).
 */
function isUrl(value: unknown, protocols: readonly string[]): boolean {
  if (typeof value !== 'string') return false
  if (protocols.length === 0) return URL_RE.test(value)
  const list = protocols.join('|')
  let pattern = urlPatterns.get(list)
  if (pattern === undefined) {
    try {
      pattern = urlPattern(list)
    } catch (error) {
      throw new InvalidRuleParameterError(
        'url',
        protocols.join(','),
        error instanceof Error ? error.message : String(error),
      )
    }
    urlPatterns.set(list, pattern)
  }
  return pattern.test(value)
}

/** Laravel's Str::startsWith() and endsWith(): text or a number, against any non-empty parameter. */
function edges(value: unknown, parameters: readonly string[], end: boolean): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') return false
  const text = String(value)
  return parameters.some((needle) => needle !== '' && (end ? text.endsWith(needle) : text.startsWith(needle)))
}

const isText = (value: unknown): boolean => typeof value === 'string' || typeof value === 'number'

const listed = (ctx: RuleContext): Record<string, string> => ({ values: ctx.parameters.join(', ') })

function compileRegex(raw: string): RegExp {
  const match = /^\/(.*)\/([a-z]*)$/.exec(raw)
  try {
    return match ? new RegExp(match[1]!, match[2]) : new RegExp(raw)
  } catch (error) {
    throw new InvalidRuleParameterError('regex', raw, error instanceof Error ? error.message : String(error))
  }
}

export const formatRules: Record<string, BuiltinRule> = {
  email: { validate: (ctx) => typeof ctx.value === 'string' && isEmail(ctx.value), messageKey: () => 'email' },
  url: { validate: (ctx) => isUrl(ctx.value, ctx.parameters), messageKey: () => 'url' },
  uuid: { validate: (ctx) => isUuid(ctx.value, ctx.parameters[0]), messageKey: () => 'uuid' },
  ulid: { validate: (ctx) => Str.isUlid(ctx.value), messageKey: () => 'ulid' },
  ascii: { validate: (ctx) => isText(ctx.value) && ASCII_RE.test(String(ctx.value)), messageKey: () => 'ascii' },
  hex_color: { validate: (ctx) => typeof ctx.value === 'string' && HEX_COLOR_RE.test(ctx.value), messageKey: () => 'hex_color' },
  /** Text that parses as JSON (a JSON body's own numbers and objects are not "a JSON string"). */
  json: {
    validate: (ctx) => {
      if (typeof ctx.value !== 'string') return false
      try {
        JSON.parse(ctx.value)
        return true
      } catch {
        return false
      }
    },
    messageKey: () => 'json',
  },
  starts_with: { validate: (ctx) => edges(ctx.value, ctx.parameters, false), messageKey: () => 'starts_with', replacements: listed },
  ends_with: { validate: (ctx) => edges(ctx.value, ctx.parameters, true), messageKey: () => 'ends_with', replacements: listed },
  doesnt_start_with: {
    validate: (ctx) => isText(ctx.value) && !edges(ctx.value, ctx.parameters, false),
    messageKey: () => 'doesnt_start_with',
    replacements: listed,
  },
  doesnt_end_with: {
    validate: (ctx) => isText(ctx.value) && !edges(ctx.value, ctx.parameters, true),
    messageKey: () => 'doesnt_end_with',
    replacements: listed,
  },
  alpha: { validate: alphaRule(ALPHA_RE, ASCII_ALPHA_RE), messageKey: () => 'alpha' },
  alpha_num: { validate: alphaRule(ALPHA_NUM_RE, ASCII_ALPHA_NUM_RE), messageKey: () => 'alpha_num' },
  alpha_dash: { validate: alphaRule(ALPHA_DASH_RE, ASCII_ALPHA_DASH_RE), messageKey: () => 'alpha_dash' },
  lowercase: {
    validate: (ctx) => (typeof ctx.value === 'string' || typeof ctx.value === 'number') && String(ctx.value).toLowerCase() === String(ctx.value),
    messageKey: () => 'lowercase',
  },
  uppercase: {
    validate: (ctx) => (typeof ctx.value === 'string' || typeof ctx.value === 'number') && String(ctx.value).toUpperCase() === String(ctx.value),
    messageKey: () => 'uppercase',
  },
  regex: {
    validate: (ctx) => typeof ctx.value === 'string' && compileRegex(ctx.parameters[0] ?? '').test(ctx.value),
    messageKey: () => 'regex',
  },
  /** Laravel's validateNotRegex(): text or a number that the pattern does not match. */
  not_regex: {
    validate: (ctx) => isText(ctx.value) && !compileRegex(ctx.parameters[0] ?? '').test(String(ctx.value)),
    messageKey: () => 'not_regex',
  },
  /** `confirmed` matches `<field>_confirmation`; `confirmed:repeat_password` names the other field (Laravel 12). */
  confirmed: {
    validate: (ctx: RuleContext) => ctx.value === Arr.get(ctx.data, ctx.parameters[0] || `${ctx.attribute}_confirmation`),
    messageKey: () => 'confirmed',
  },
  same: {
    validate: (ctx) => ctx.value === Arr.get(ctx.data, ctx.parameters[0] ?? ''),
    messageKey: () => 'same',
    replacements: (ctx) => ({ other: displayName(ctx, ctx.parameters[0] ?? '') }),
  },
  different: {
    validate: (ctx) => ctx.value !== Arr.get(ctx.data, ctx.parameters[0] ?? ''),
    messageKey: () => 'different',
    replacements: (ctx) => ({ other: displayName(ctx, ctx.parameters[0] ?? '') }),
  },
  digits: {
    validate: (ctx) =>
      typeof ctx.value !== 'object' && new RegExp(`^\\d{${ctx.parameters[0]}}$`).test(String(ctx.value)),
    messageKey: () => 'digits',
    replacements: (ctx) => ({ digits: ctx.parameters[0] ?? '' }),
  },
}
