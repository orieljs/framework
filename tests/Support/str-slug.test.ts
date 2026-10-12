import { Str } from '@orieljs/support'
import { describe, expect, test } from 'vitest'

// Every expectation below is what Laravel 12's Str::slug() and Str::ascii() return for the same input.
describe("Str.slug() transliterates first, as Laravel's does", () => {
  test.each([
    ['Café crème', 'cafe-creme'],
    ['naïve façade', 'naive-facade'],
    ['Straße', 'strasse'],
    ['Łódź', 'lodz'],
    ['Ørsted Æble Œuvre', 'orsted-aeble-oeuvre'],
    ['Þór og Ðoddi', 'thor-og-doddi'],
    ['Ćevapi i čevapčići', 'cevapi-i-cevapcici'],
    ['Ąę ść', 'ae-sc'],
    ['Ünïcödé', 'unicode'],
    ['été', 'ete'],
    ['Ελληνικά', 'ellinika'],
    ['Ελλάδα', 'ellada'],
    ['Αυτό είναι ουρανός', 'auto-inai-oyranos'],
    ['Привет, мир!', 'privet-mir'],
    ['Київ', 'kiyiv'],
    ['Беларусь', 'belarus'],
    ['Србија', 'srbija'],
    ['مرحبا بالعالم', 'mrhba-balaaalm'],
    ['გამარჯობა', 'gamarjoba'],
    ['İstanbul’da', 'istanbulda'],
    ['1,000 €', '1000-eur'],
    ['Ⅻ ½ ²', '2'],
  ])('%j → %j', (title, slug) => {
    expect(Str.slug(title)).toBe(slug)
  })

  test("what has no ASCII form is dropped, as in Laravel: '日本語' gives '', and C# and C++ both give c", () => {
    expect(Str.slug('日本語')).toBe('')
    expect(Str.slug('🎉 Party time')).toBe('party-time')
    expect(Str.slug('C# and C++')).toBe('c-and-c')
  })

  test("'@' reads 'at', underscores and dashes become the separator, and the ends are trimmed", () => {
    expect(Str.slug('über@home')).toBe('uber-at-home')
    expect(Str.slug('snake_case and kebab-case')).toBe('snake-case-and-kebab-case')
    expect(Str.slug('--Already--slugged--')).toBe('already-slugged')
    expect(Str.slug(' Héllo, World! 2026 ')).toBe('hello-world-2026')
    expect(Str.slug('nbsp here\tand\nthere')).toBe('nbsp-here-and-there')
  })

  test('another separator, a custom dictionary, or no transliteration (language null)', () => {
    expect(Str.slug('Hello World-x', '_')).toBe('hello_world_x')
    expect(Str.slug('a.b.c', '.')).toBe('a.b.c')
    expect(Str.slug('5 & 6 @ home', '-', 'en', { '&': 'and', '@': 'at' })).toBe('5-and-6-at-home')
    expect(Str.slug('Café crème 日本語', '-', null)).toBe('café-crème-日本語')
    expect(Str.slug('Привет мир', '-', null)).toBe('привет-мир')
  })
})

describe('Str.ascii()', () => {
  test.each([
    ['Café crème', 'Cafe creme'],
    ['Straße', 'Strasse'],
    ['Ørsted Æble Œuvre', 'Orsted AEble OEuvre'],
    ['Þór og Ðoddi', 'THor og Doddi'],
    ['Ελληνικά Ου', 'Ellinika Oy'],
    ['Привет, мир!', 'Privet, mir!'],
    ['İstanbul’da', "Istanbul'da"],
    ['1,000 €', '1,000 EUR'],
    ['🎉 Party time', ' Party time'],
    ['nbsp here\tand\nthere', 'nbsp here and there'],
    ['C# and C++', 'C# and C++'],
  ])('%j → %j', (value, ascii) => {
    expect(Str.ascii(value)).toBe(ascii)
  })
})
