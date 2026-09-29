import { randomUUID } from 'node:crypto'
import { DatabaseError, LogicError } from '../../errors'

const FIRST_NAMES = [
  'Taylor', 'Abigail', 'Dayle', 'Mohamed', 'Jess', 'Nuno', 'James', 'Tim', 'Joe', 'Dries', 'Ana', 'Maria', 'Sofia',
  'Liam', 'Noah', 'Emma', 'Olivia', 'Ava', 'Mia', 'Lucas', 'Hugo', 'Lea', 'Ines', 'Yuki', 'Aarav', 'Zara', 'Omar',
  'Chloe', 'Ethan', 'Grace', 'Isaac', 'Julia', 'Kai', 'Leo', 'Nora', 'Owen', 'Priya', 'Quinn', 'Ruby', 'Sam',
]
const LAST_NAMES = [
  'Otwell', 'Smith', 'Johnson', 'Brown', 'Garcia', 'Miller', 'Davis', 'Martin', 'Lopez', 'Wilson', 'Anderson',
  'Thomas', 'Moore', 'Jackson', 'White', 'Harris', 'Clark', 'Lewis', 'Walker', 'Hall', 'Young', 'King', 'Wright',
  'Scott', 'Green', 'Baker', 'Adams', 'Nelson', 'Hill', 'Campbell', 'Mitchell', 'Roberts', 'Carter', 'Phillips',
]
const WORDS = [
  'lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing', 'elit', 'sed', 'do', 'eiusmod', 'tempor',
  'incididunt', 'ut', 'labore', 'et', 'dolore', 'magna', 'aliqua', 'enim', 'ad', 'minim', 'veniam', 'quis', 'nostrud',
  'exercitation', 'ullamco', 'laboris', 'nisi', 'aliquip', 'ex', 'ea', 'commodo', 'consequat', 'duis', 'aute',
  'irure', 'in', 'reprehenderit', 'voluptate', 'velit', 'esse', 'cillum', 'fugiat', 'nulla', 'pariatur', 'excepteur',
  'sint', 'occaecat', 'cupidatat', 'non', 'proident', 'sunt', 'culpa', 'qui', 'officia', 'deserunt', 'mollit', 'anim',
]
const DOMAINS = ['example.com', 'example.org', 'example.net']
const CITIES = ['Springfield', 'Riverside', 'Fairview', 'Madison', 'Georgetown', 'Clinton', 'Salem', 'Franklin', 'Greenville', 'Bristol']
const COUNTRIES = ['France', 'Japan', 'Brazil', 'Canada', 'India', 'Kenya', 'Spain', 'Norway', 'Chile', 'Vietnam']
const COMPANY_SUFFIXES = ['Inc', 'LLC', 'Group', 'Ltd', 'and Sons']

/** Thrown by fake().unique() when it can't find a new value (Laravel's OverflowException). */
export class FakerOverflowError extends DatabaseError {
  override readonly name = 'FakerOverflowError'
}

const DURATION = /^([+-]?\d+)\s*(second|minute|hour|day|week|month|year)s?$/i
const UNIT_MS: Record<string, number> = {
  second: 1000, minute: 60_000, hour: 3_600_000, day: 86_400_000, week: 604_800_000, month: 2_629_800_000, year: 31_557_600_000,
}

/**
 * A small built-in fake data generator for factories and tests (the subset of Faker that factories typically use).
 * Seedable for repeatable data: fake().seed(1234). For anything richer, use sequence() or plain JavaScript.
 */
export class Faker {
  private state = Math.floor(Math.random() * 2 ** 32)
  private uniqueProxy: Faker | undefined
  private readonly seen = new Map<string, Set<unknown>>()

  /** Makes the sequence repeatable. */
  seed(seed: number): this {
    this.state = seed >>> 0
    return this
  }

  /** A float in [0, 1) (mulberry32). */
  random(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = this.state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /**
   * The same generator, but every call returns a value it hasn't returned before (per method). reset clears the
   * memory. Throws FakerOverflowError after 10000 tries.
   */
  unique(reset = false): Faker {
    if (reset) this.seen.clear()
    this.uniqueProxy ??= new Proxy(this, {
      get: (target, key, receiver) => {
        const value: unknown = Reflect.get(target, key, receiver)
        if (typeof value !== 'function' || typeof key === 'symbol' || key === 'unique' || key === 'seed' || key === 'random') return value
        return (...args: unknown[]) => {
          const seen = target.seen.get(key) ?? new Set<unknown>()
          target.seen.set(key, seen)
          for (let i = 0; i < 10_000; i++) {
            const candidate: unknown = (value as (...a: unknown[]) => unknown).apply(target, args)
            const fingerprint = typeof candidate === 'object' ? JSON.stringify(candidate) : candidate
            if (!seen.has(fingerprint)) {
              seen.add(fingerprint)
              return candidate
            }
          }
          throw new FakerOverflowError('Maximum retries of 10000 reached without finding a unique value')
        }
      },
    })
    return this.uniqueProxy
  }

  numberBetween(min = 0, max = 2147483647): number {
    return Math.floor(this.random() * (max - min + 1)) + min
  }

  /** A random integer with up to `digits` digits (strict: exactly that many). */
  randomNumber(digits = 9, strict = false): number {
    const max = 10 ** digits - 1
    return strict ? this.numberBetween(10 ** (digits - 1), max) : this.numberBetween(0, max)
  }

  randomFloat(decimals = 2, min = 0, max = 1000): number {
    return Number((this.random() * (max - min) + min).toFixed(decimals))
  }

  randomDigit(): number {
    return this.numberBetween(0, 9)
  }

  /** true with `chanceOfGettingTrue` percent. */
  boolean(chanceOfGettingTrue = 50): boolean {
    return this.random() * 100 < chanceOfGettingTrue
  }

  randomElement<T>(items: readonly T[]): T {
    if (!items.length) throw new LogicError('randomElement() needs at least one item.')
    return items[this.numberBetween(0, items.length - 1)]!
  }

  /** `count` distinct items, in random order. */
  randomElements<T>(items: readonly T[], count = 1): T[] {
    const pool = [...items]
    const picked: T[] = []
    while (picked.length < count && pool.length) picked.push(pool.splice(this.numberBetween(0, pool.length - 1), 1)[0]!)
    return picked
  }

  shuffle<T>(items: readonly T[]): T[] {
    return this.randomElements(items, items.length)
  }

  firstName(): string {
    return this.randomElement(FIRST_NAMES)
  }

  lastName(): string {
    return this.randomElement(LAST_NAMES)
  }

  name(): string {
    return `${this.firstName()} ${this.lastName()}`
  }

  userName(): string {
    return `${this.firstName().toLowerCase()}.${this.lastName().toLowerCase()}${this.numberBetween(1, 999)}`
  }

  /** An address at example.com/org/net, which never delivers mail. */
  safeEmail(): string {
    return `${this.userName()}@${this.randomElement(DOMAINS)}`
  }

  email(): string {
    return this.safeEmail()
  }

  word(): string {
    return this.randomElement(WORDS)
  }

  words(count = 3): string[] {
    return Array.from({ length: count }, () => this.word())
  }

  sentence(words = 6): string {
    const text = this.words(Math.max(1, words)).join(' ')
    return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`
  }

  sentences(count = 3): string[] {
    return Array.from({ length: count }, () => this.sentence(this.numberBetween(4, 10)))
  }

  paragraph(sentences = 3): string {
    return this.sentences(sentences).join(' ')
  }

  paragraphs(count = 3): string[] {
    return Array.from({ length: count }, () => this.paragraph())
  }

  /** Text of at most `maxChars` characters. */
  text(maxChars = 200): string {
    let text = ''
    while (text.length < maxChars) text = text ? `${text} ${this.sentence()}` : this.sentence()
    return text.slice(0, maxChars).trimEnd()
  }

  slug(words = 3): string {
    return this.words(words).join('-')
  }

  title(): string {
    return this.sentence(this.numberBetween(2, 5)).slice(0, -1)
  }

  url(): string {
    return `https://${this.randomElement(DOMAINS)}/${this.slug()}`
  }

  city(): string {
    return this.randomElement(CITIES)
  }

  country(): string {
    return this.randomElement(COUNTRIES)
  }

  company(): string {
    return `${this.lastName()} ${this.randomElement(COMPANY_SUFFIXES)}`
  }

  phoneNumber(): string {
    return this.numerify('+1-###-###-####')
  }

  uuid(): string {
    return randomUUID()
  }

  /** Replaces every # with a digit. */
  numerify(pattern = '###'): string {
    return pattern.replace(/#/g, () => String(this.randomDigit()))
  }

  /** Replaces every ? with a letter. */
  lexify(pattern = '????'): string {
    return pattern.replace(/\?/g, () => String.fromCharCode(97 + this.numberBetween(0, 25)))
  }

  /** numerify() and lexify() together. */
  bothify(pattern = '## ??'): string {
    return this.lexify(this.numerify(pattern))
  }

  hexColor(): string {
    return `#${this.numberBetween(0, 0xffffff).toString(16).padStart(6, '0')}`
  }

  /** A date between two points ('-30 years', 'now', '+1 week', a Date). */
  dateTimeBetween(start: Date | string = '-30 years', end: Date | string = 'now'): Date {
    const from = this.resolveDate(start).getTime()
    const to = this.resolveDate(end).getTime()
    return new Date(Math.floor(from + this.random() * (to - from)))
  }

  /** A date before `max` (default now). */
  dateTime(max: Date | string = 'now'): Date {
    return this.dateTimeBetween(new Date(0), max)
  }

  /** A Y-m-d date string before `max`. */
  date(max: Date | string = 'now'): string {
    return this.dateTime(max).toISOString().slice(0, 10)
  }

  private resolveDate(value: Date | string): Date {
    if (value instanceof Date) return value
    if (value === 'now') return new Date()
    const match = DURATION.exec(value.trim())
    if (match) return new Date(Date.now() + Number(match[1]) * UNIT_MS[match[2]!.toLowerCase()]!)
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) throw new LogicError(`Unable to parse [${value}] as a date.`)
    return parsed
  }
}

let shared: Faker | undefined

/** The shared fake data generator (Laravel's fake() helper): fake().name(), fake().unique().safeEmail(). */
export function fake(): Faker {
  return (shared ??= new Faker())
}
