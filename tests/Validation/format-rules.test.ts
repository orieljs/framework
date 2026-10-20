import { builtinRules, InvalidRuleParameterError, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test, vi } from 'vitest'
import { resolver } from '../../src/Oriel/Validation/rules/network'

const passes = (value: unknown, rule: string) => new ValidatorImpl({ field: value }, { field: rule }, {}, {}, builtinRules).passes()

const message = async (value: unknown, rule: string) => {
  const validator = new ValidatorImpl({ field: value }, { field: rule }, {}, {}, builtinRules)
  await validator.passes()
  return validator.errors().first('field')
}

describe('text formats', () => {
  test('ascii: the printable ASCII characters and tab, line feed and carriage return (a number passes)', async () => {
    expect(await passes('Hello, World! ~', 'ascii')).toBe(true)
    expect(await passes('tab\there\r\n', 'ascii')).toBe(true)
    expect(await passes(42, 'ascii')).toBe(true)
    expect(await passes('café', 'ascii')).toBe(false)
    expect(await passes('\u0000', 'ascii')).toBe(false)
    expect(await message('é', 'ascii')).toBe('The field field must only contain single-byte alphanumeric characters and symbols.')
  })

  test('email: one @ with text before it, no whitespace, and a dot inside the domain', async () => {
    for (const email of ['a@b.c', 'a.b@c.d', 'a@b.c.d', 'a@b..c', 'a@.b.c', 'a@b.c.', '"x"@y.z', 'ü@ü.ü', '<a>@b.c', 'a@b.c\u200b']) {
      expect(await passes(email, 'email'), JSON.stringify(email)).toBe(true)
    }
    for (const email of [
      '@b.c', 'a@', 'a@b', 'a@.', 'a@.b', 'a@b.', 'a@..', 'a@@b.c', 'a@b.c@d.e', 'a b@c.d', 'a@b.c ', ' a@b.c',
      'a@b.c\n', 'a\u00a0@b.c', 'a@b\u2028.c', 'a@b.\tc', 'a\ufeff@b.c', 42,
    ]) {
      expect(await passes(email, 'email'), JSON.stringify(email)).toBe(false)
    }
    expect(await message('nope', 'email')).toBe('The field field must be a valid email address.')
  })

  test('email: a long address answers at once', async () => {
    const started = performance.now()
    expect(await passes(`a@${'a.'.repeat(50_000)}@`, 'email')).toBe(false)
    expect(await passes(`a@${'a.'.repeat(50_000)} `, 'email')).toBe(false)
    expect(await passes(`a@${'a.'.repeat(50_000)}a`, 'email')).toBe(true)
    expect(performance.now() - started).toBeLessThan(1000)
  }, 60_000)

  test('hex_color: #rgb, #rgba, #rrggbb, #rrggbbaa', async () => {
    for (const color of ['#fff', '#FFFA', '#a1b2c3', '#a1b2c3d4']) expect(await passes(color, 'hex_color'), color).toBe(true)
    for (const color of ['fff', '#ff', '#fffff', '#ggg', 123]) expect(await passes(color, 'hex_color'), String(color)).toBe(false)
    expect(await message('red', 'hex_color')).toBe('The field field must be a valid hexadecimal color.')
  })

  test('json: text that parses as JSON', async () => {
    for (const json of ['{"a":1}', '[1,2]', '"x"', '12', 'null']) expect(await passes(json, 'json'), json).toBe(true)
    for (const bad of ['{a:1}', "{'a':1}", 12, ['x']]) expect(await passes(bad, 'json'), String(bad)).toBe(false)
    expect(await message('{', 'json')).toBe('The field field must be a valid JSON string.')
  })

  test('ulid, and uuid of any version or of the one named', async () => {
    expect(await passes('01ARZ3NDEKTSV4RRFFQ69G5FAV', 'ulid')).toBe(true)
    expect(await passes('81ARZ3NDEKTSV4RRFFQ69G5FAV', 'ulid')).toBe(false)
    expect(await message('nope', 'ulid')).toBe('The field field must be a valid ULID.')
    const v7 = '01890a5d-ac96-774b-bcce-b302099a8057'
    expect(await passes(v7, 'uuid')).toBe(true)
    expect(await passes('00000000-0000-0000-0000-000000000000', 'uuid')).toBe(true)
    expect(await passes(v7, 'uuid:7')).toBe(true)
    expect(await passes(v7, 'uuid:4')).toBe(false)
    expect(await passes('ffffffff-ffff-ffff-ffff-ffffffffffff', 'uuid:max')).toBe(true)
    expect(await passes('00000000-0000-0000-0000-000000000000', 'uuid:nil')).toBe(true)
    expect(await passes(v7, 'uuid:nil')).toBe(false)
    // A numbered version needs the RFC variant (8, 9, a or b), as Laravel's Str::isUuid($value, 4) does.
    const notRfc = '9b2f1d1e-3c3a-4b9e-0c1a-1234567890ab'
    expect(await passes(notRfc, 'uuid')).toBe(true)
    expect(await passes(notRfc, 'uuid:4')).toBe(false)
    expect(await passes('9b2f1d1e-3c3a-4b9e-bc1a-1234567890ab', 'uuid:4')).toBe(true)
  })

  test('url: a scheme with :// and a host; url:http,https names the schemes allowed', async () => {
    expect(await passes('https://example.com/a?b=1#c', 'url')).toBe(true)
    expect(await passes('ftp://files.example.com', 'url')).toBe(true)
    expect(await passes('javascript:alert(1)', 'url')).toBe(false)
    expect(await passes('mailto:ann@example.com', 'url')).toBe(false)
    expect(await passes('https://', 'url')).toBe(false)
    expect(await passes('ftp://files.example.com', 'url:http,https')).toBe(false)
    expect(await passes('HTTPS://example.com', 'url:http,https')).toBe(true)
  })

  test("url: Laravel's pattern for the scheme, host, path, query and fragment", async () => {
    for (const url of [
      'https://example.com/a b',
      'https://example.com/"><script>alert(1)</script>',
      'https://example.com/%zz',
      'foo://bar',
      'https://exa\\mple.com',
      'https://example.com\\@evil.com',
      'https://a',
      'https://example.com/a<b',
      'https://example.com/a[b]',
      'https://example.com:abc',
    ]) {
      expect(await passes(url, 'url'), url).toBe(false)
    }
    for (const url of [
      'https://münchen.de/straße?q=ä#ü',
      'https://xn--mnchen-3ya.de',
      'https://user:pa%20ss@example.com:8080/p',
      'http://[2001:db8::1]:80/',
      'http://192.168.0.1',
      'https://example.com?a[]=1',
      'coap+tcp://x.y',
      'https://example.com\n',
    ]) {
      expect(await passes(url, 'url'), url).toBe(true)
    }
    expect(await passes('s3://bucket/key', 'url:http,https')).toBe(false)
    await expect(passes('https://example.com', 'url:(')).rejects.toThrow(InvalidRuleParameterError)
  })

  // Laravel's literal domain pattern takes about 9 s on Node and 2 s on Bun to refuse twenty labels (on Node each
  // label more takes over twice as long), so a return of that pattern fails the bound instead of stalling the run.
  test('url: a long host answers at once', async () => {
    const labels = 'xn--a'.repeat(20)
    const started = performance.now()
    expect(await passes(`https://${labels}"`, 'url')).toBe(false)
    expect(await passes(`https://${'a'.repeat(20_000)}"`, 'url')).toBe(false)
    expect(await passes(`https://${labels}.com`, 'url')).toBe(true)
    expect(performance.now() - started).toBeLessThan(1000)
  }, 120_000)

  test('not_regex: the opposite of regex, a comma in the pattern kept', async () => {
    expect(await passes('abc', 'not_regex:/^\\d+$/')).toBe(true)
    expect(await passes('123', 'not_regex:/^\\d+$/')).toBe(false)
    expect(await passes(123, 'not_regex:/^\\d+$/')).toBe(false)
    expect(await passes('ab', 'not_regex:/^[a-z]{1,2}$/')).toBe(false)
    expect(await passes('abc', 'not_regex:/^[a-z]{1,2}$/')).toBe(true)
    expect(await passes(['x'], 'not_regex:/x/')).toBe(false)
    expect(await message('123', 'not_regex:/^\\d+$/')).toBe('The field field format is invalid.')
  })

  test('starts_with, ends_with and their opposites take a list', async () => {
    expect(await passes('https://x', 'starts_with:http://,https://')).toBe(true)
    expect(await passes('ftp://x', 'starts_with:http://,https://')).toBe(false)
    expect(await passes(1234, 'starts_with:12')).toBe(true)
    expect(await passes('photo.png', 'ends_with:.jpg,.png')).toBe(true)
    expect(await passes('admin-panel', 'doesnt_start_with:admin,root')).toBe(false)
    expect(await passes('my-admin', 'doesnt_start_with:admin,root')).toBe(true)
    expect(await passes('notes.exe', 'doesnt_end_with:.exe,.bat')).toBe(false)
    expect(await passes(['a'], 'doesnt_end_with:.exe')).toBe(false)
    expect(await message('ftp://x', 'starts_with:http://,https://')).toBe('The field field must start with one of the following: http://, https://.')
    expect(await message('a.txt', 'ends_with:.jpg,.png')).toBe('The field field must end with one of the following: .jpg, .png.')
    expect(await message('admin', 'doesnt_start_with:admin')).toBe('The field field must not start with one of the following: admin.')
    expect(await message('a.exe', 'doesnt_end_with:.exe')).toBe('The field field must not end with one of the following: .exe.')
  })
})

describe('network formats', () => {
  test('ip, ipv4 and ipv6', async () => {
    expect(await passes('192.168.1.10', 'ip')).toBe(true)
    expect(await passes('2001:db8::1', 'ip')).toBe(true)
    expect(await passes('256.1.1.1', 'ip')).toBe(false)
    expect(await passes('192.168.1.10', 'ipv4')).toBe(true)
    expect(await passes('2001:db8::1', 'ipv4')).toBe(false)
    expect(await passes('2001:db8::1', 'ipv6')).toBe(true)
    expect(await passes('192.168.1.10', 'ipv6')).toBe(false)
    expect(await message('x', 'ip')).toBe('The field field must be a valid IP address.')
    expect(await message('x', 'ipv4')).toBe('The field field must be a valid IPv4 address.')
    expect(await message('x', 'ipv6')).toBe('The field field must be a valid IPv6 address.')
  })

  test("mac_address: PHP's three forms", async () => {
    for (const mac of ['01-23-45-67-89-ab', '01:23:45:67:89:AB', '0123.4567.89ab']) expect(await passes(mac, 'mac_address'), mac).toBe(true)
    for (const mac of ['01-23-45:67:89:ab', '0123456789ab', '01:23:45:67:89']) expect(await passes(mac, 'mac_address'), mac).toBe(false)
    expect(await message('x', 'mac_address')).toBe('The field field must be a valid MAC address.')
  })

  test('active_url: the host has an address', { timeout: 15_000 }, async () => {
    expect(await passes('http://localhost:8940/x', 'active_url')).toBe(true)
    expect(await passes('not a url', 'active_url')).toBe(false)
  })

  test('active_url: a host the resolver has no address for fails', async () => {
    const notFound = Object.assign(new Error('getaddrinfo ENOTFOUND no-such-host.invalid'), { code: 'ENOTFOUND' })
    const lookup = vi.spyOn(resolver, 'lookup').mockRejectedValue(notFound)
    try {
      expect(await passes('https://no-such-host.invalid', 'active_url')).toBe(false)
      expect(await message('https://no-such-host.invalid', 'active_url')).toBe('The field field must be a valid URL.')
      expect(lookup).toHaveBeenCalledWith('no-such-host.invalid', { all: true })
    } finally {
      lookup.mockRestore()
    }
  })
})

describe('timezone', () => {
  test('an IANA zone in a region, or UTC, in its own case', async () => {
    for (const zone of ['Europe/London', 'America/Argentina/Buenos_Aires', 'Asia/Kolkata', 'UTC', 'America/Port-au-Prince']) {
      expect(await passes(zone, 'timezone'), zone).toBe(true)
    }
    for (const zone of ['europe/london', 'utc', 'Mars/Olympus', 'US/Eastern', 'Etc/GMT+5', 'GMT', 42]) expect(await passes(zone, 'timezone'), String(zone)).toBe(false)
    expect(await message('nope', 'timezone')).toBe('The field field must be a valid timezone.')
  })

  test('a zone written in another case fails, in every group; old link names in their own case still pass', async () => {
    for (const zone of [
      'Europe/LONDON', 'Europe/LoNdOn', 'Europe/london', 'Asia/KOLKATA', 'Asia/CALCUTTA', 'Asia/calcutta',
      'America/Argentina/BUENOS_AIRES', 'America/PORT-AU-PRINCE', 'America/Port-Au-Prince', 'Europe/KYIV',
    ]) {
      expect(await passes(zone, 'timezone'), zone).toBe(false)
    }
    expect(await passes('Europe/PARIS', 'timezone:Europe')).toBe(false)
    expect(await passes('America/NEW_YORK', 'timezone:all_with_bc')).toBe(false)
    expect(await passes('America/CHICAGO', 'timezone:per_country,US')).toBe(false)
    for (const zone of ['Asia/Calcutta', 'Europe/Kiev', 'Europe/Kyiv', 'America/Buenos_Aires', 'Europe/Belfast']) {
      expect(await passes(zone, 'timezone'), zone).toBe(true)
    }
    expect(await passes('America/New_York', 'timezone:all_with_bc')).toBe(true)
  })

  test('timezone:<region>, timezone:all_with_bc and timezone:per_country,<code>', async () => {
    expect(await passes('Europe/Paris', 'timezone:Europe')).toBe(true)
    expect(await passes('Asia/Tokyo', 'timezone:europe')).toBe(false)
    expect(await passes('UTC', 'timezone:utc')).toBe(true)
    expect(await passes('US/Eastern', 'timezone:all_with_bc')).toBe(true)
    expect(await passes('Etc/GMT+5', 'timezone:all_with_bc')).toBe(true)
    expect(await passes('America/Chicago', 'timezone:per_country,US')).toBe(true)
    expect(await passes('Asia/Kolkata', 'timezone:per_country,IN')).toBe(true)
    expect(await passes('Europe/Paris', 'timezone:per_country,US')).toBe(false)
    await expect(passes('UTC', 'timezone:moon')).rejects.toThrow(InvalidRuleParameterError)
  })
})
