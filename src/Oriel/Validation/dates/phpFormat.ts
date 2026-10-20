import { InvalidRuleParameterError } from '../errors'

/**
 * PHP's DateTime::createFromFormat('!' . $format) and DateTime::format($format), for the format characters a date
 * format rule can round-trip: d j D l S F M m n Y y a A g h G H i s v u O P p U, `\` to escape a character, and any
 * other character as itself. Unparsed fields are those of 1970-01-01 00:00:00, as with PHP's leading `!`.
 */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** PHP's format characters this module doesn't read: a format using one is a mistake in the rule. */
const UNSUPPORTED = new Set(['z', 'W', 't', 'L', 'o', 'X', 'x', 'B', 'e', 'I', 'T', 'Z', 'c', 'r', 'N', 'w', '#', '?', '*', '+'])

interface Fields {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  micro: number
  /** Minutes east of UTC, when the value names its offset. */
  offset: number | undefined
  /** Seconds since the epoch, when the format has U. */
  unix: number | undefined
}

const pad = (value: number, length: number): string => String(Math.abs(value)).padStart(length, '0')

function suffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return 'th'
  return ['th', 'st', 'nd', 'rd'][day % 10] ?? 'th'
}

function formatOffset(offset: number, colon: boolean): string {
  const sign = offset < 0 ? '-' : '+'
  return `${sign}${pad(Math.trunc(Math.abs(offset) / 60), 2)}${colon ? ':' : ''}${pad(Math.abs(offset) % 60, 2)}`
}

/** Reads the value against the format; undefined when it doesn't fit (PHP's createFromFormat() returning false). */
function parse(format: string, value: string): Fields | undefined {
  const fields: Fields = { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, micro: 0, offset: undefined, unix: undefined }
  let meridiem: 'am' | 'pm' | undefined
  let twelveHour = false
  let position = 0

  const digits = (min: number, max: number): number | undefined => {
    const match = new RegExp(`^\\d{${min},${max}}`).exec(value.slice(position))
    if (!match) return undefined
    position += match[0].length
    return Number(match[0])
  }
  const word = (names: readonly string[], short: boolean): number | undefined => {
    const match = /^[A-Za-z]+/.exec(value.slice(position))
    if (!match) return undefined
    const text = match[0].toLowerCase()
    const index = names.findIndex((name) => name.toLowerCase() === text || (short && name.slice(0, 3).toLowerCase() === text))
    if (index === -1) return undefined
    position += match[0].length
    return index
  }
  const offset = (colon: 'required' | 'none' | 'z'): number | undefined => {
    const rest = value.slice(position)
    if (colon === 'z' && rest.startsWith('Z')) {
      position += 1
      return 0
    }
    const match = (colon === 'none' ? /^([+-])(\d{2})(\d{2})/ : /^([+-])(\d{2}):(\d{2})/).exec(rest)
    if (!match) return undefined
    position += match[0].length
    return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
  }

  for (let i = 0; i < format.length; i++) {
    const char = format[i]!
    let read: number | undefined = 0
    switch (char) {
      case '!':
      case '|':
        continue
      case '\\':
        i++
        if (value[position] !== format[i]) return undefined
        position++
        continue
      case 'd':
      case 'j':
        read = digits(1, 2)
        if (read !== undefined) fields.day = read
        break
      case 'D':
      case 'l':
        read = word(DAYS, true)
        break
      case 'S':
        if (!/^(st|nd|rd|th)/i.test(value.slice(position))) return undefined
        position += 2
        break
      case 'F':
      case 'M':
        read = word(MONTHS, true)
        if (read !== undefined) fields.month = read + 1
        break
      case 'm':
      case 'n':
        read = digits(1, 2)
        if (read !== undefined) fields.month = read
        break
      case 'Y':
        read = digits(1, 4)
        if (read !== undefined) fields.year = read
        break
      case 'y':
        read = digits(2, 2)
        if (read !== undefined) fields.year = read + (read < 70 ? 2000 : 1900)
        break
      case 'a':
      case 'A': {
        const match = /^(am|pm)/i.exec(value.slice(position))
        if (!match) return undefined
        position += 2
        meridiem = match[1]!.toLowerCase() as 'am' | 'pm'
        break
      }
      case 'g':
      case 'h':
        read = digits(1, 2)
        if (read !== undefined && (read < 1 || read > 12)) return undefined
        if (read !== undefined) fields.hour = read
        twelveHour = true
        break
      case 'G':
      case 'H':
        read = digits(1, 2)
        if (read !== undefined) fields.hour = read
        break
      case 'i':
        read = digits(2, 2)
        if (read !== undefined) fields.minute = read
        break
      case 's':
        read = digits(2, 2)
        if (read !== undefined) fields.second = read
        break
      case 'v':
        read = digits(3, 3)
        if (read !== undefined) fields.micro = read * 1000
        break
      case 'u': {
        const match = /^\d{1,6}/.exec(value.slice(position))
        read = match ? Number(match[0].padEnd(6, '0')) : undefined
        if (match) position += match[0].length
        if (read !== undefined) fields.micro = read
        break
      }
      case 'O':
        read = fields.offset = offset('none')
        break
      case 'P':
        read = fields.offset = offset('required')
        break
      case 'p':
        read = fields.offset = offset('z')
        break
      case 'U': {
        const match = /^-?\d+/.exec(value.slice(position))
        read = match ? Number(match[0]) : undefined
        if (match) position += match[0].length
        fields.unix = read
        break
      }
      default:
        if (value[position] !== char) return undefined
        position++
        continue
    }
    if (read === undefined) return undefined
  }
  if (position !== value.length) return undefined
  if (twelveHour && meridiem !== undefined) fields.hour = (fields.hour % 12) + (meridiem === 'pm' ? 12 : 0)
  return fields
}

/**
 * The fields as a Date whose UTC fields are the value's wall clock (overflowing fields roll over, as PHP's do). The
 * setters keep years below 100 as they are (Date.UTC() would read 26 as 1926).
 */
function wallClock(fields: Fields): Date {
  if (fields.unix !== undefined) return new Date(fields.unix * 1000)
  const date = new Date(0)
  date.setUTCFullYear(fields.year, fields.month - 1, fields.day)
  date.setUTCHours(fields.hour, fields.minute, fields.second, Math.floor(fields.micro / 1000))
  return date
}

/** PHP's DateTime::format() for the supported characters, reading the UTC fields of `date` in the value's offset. */
function format(format: string, date: Date, micro: number, offset: number): string {
  let out = ''
  for (let i = 0; i < format.length; i++) {
    const char = format[i]!
    const day = date.getUTCDate()
    const hour = date.getUTCHours()
    switch (char) {
      case '!':
      case '|':
        break
      case '\\':
        i++
        out += format[i] ?? ''
        break
      case 'd': out += pad(day, 2); break
      case 'j': out += String(day); break
      case 'D': out += DAYS[date.getUTCDay()]!.slice(0, 3); break
      case 'l': out += DAYS[date.getUTCDay()]!; break
      case 'S': out += suffix(day); break
      case 'F': out += MONTHS[date.getUTCMonth()]!; break
      case 'M': out += MONTHS[date.getUTCMonth()]!.slice(0, 3); break
      case 'm': out += pad(date.getUTCMonth() + 1, 2); break
      case 'n': out += String(date.getUTCMonth() + 1); break
      case 'Y': out += pad(date.getUTCFullYear(), 4); break
      case 'y': out += pad(date.getUTCFullYear() % 100, 2); break
      case 'a': out += hour < 12 ? 'am' : 'pm'; break
      case 'A': out += hour < 12 ? 'AM' : 'PM'; break
      case 'g': out += String(hour % 12 || 12); break
      case 'h': out += pad(hour % 12 || 12, 2); break
      case 'G': out += String(hour); break
      case 'H': out += pad(hour, 2); break
      case 'i': out += pad(date.getUTCMinutes(), 2); break
      case 's': out += pad(date.getUTCSeconds(), 2); break
      case 'v': out += pad(Math.floor(micro / 1000), 3); break
      case 'u': out += pad(micro, 6); break
      case 'O': out += formatOffset(offset, false); break
      case 'P': out += formatOffset(offset, true); break
      case 'p': out += offset === 0 ? 'Z' : formatOffset(offset, true); break
      case 'U': out += String(Math.floor(date.getTime() / 1000)); break
      default: out += char
    }
  }
  return out
}

/** Throws InvalidRuleParameterError for a format character this module can't read (a developer error, a 500). */
export function assertSupportedFormat(rule: string, dateFormat: string): void {
  for (let i = 0; i < dateFormat.length; i++) {
    if (dateFormat[i] === '\\') i++
    else if (UNSUPPORTED.has(dateFormat[i]!)) {
      throw new InvalidRuleParameterError(rule, dateFormat, `the format character "${dateFormat[i]!}" is not supported`)
    }
  }
}

/** Laravel's validateDateFormat() for one format: the value reads with it and formats back to the same text. */
export function matchesFormat(dateFormat: string, value: string): boolean {
  const fields = parse(dateFormat, value)
  if (!fields) return false
  const offset = fields.offset ?? 0
  return format(dateFormat, wallClock(fields), fields.micro, offset) === value
}

/**
 * The epoch milliseconds the value names when read with the format, or NaN. A value without an offset (and without U)
 * is local time, like the other date rules' bare dates.
 */
export function timestampWithFormat(dateFormat: string, value: string): number {
  const fields = parse(dateFormat, value)
  if (!fields) return Number.NaN
  if (fields.unix !== undefined) return fields.unix * 1000
  const utc = wallClock(fields).getTime()
  if (fields.offset !== undefined) return utc - fields.offset * 60_000
  const local = new Date(0)
  local.setFullYear(fields.year, fields.month - 1, fields.day)
  local.setHours(fields.hour, fields.minute, fields.second, Math.floor(fields.micro / 1000))
  return local.getTime()
}
