import { Config, Repository } from '@orieljs/config'
import { ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { describe, expect, test } from 'vitest'

const app = () => {
  const container = new Container()
  container.instance(
    ConfigRepository,
    new Repository({ app: { name: 'Oriel', debug: false, port: 8940, ratio: 1.5, providers: ['A'] }, services: { stripe: { key: 'pk_test' } } }),
  )
  return container
}

describe('Config: the facade over the config repository', () => {
  test('get, set, has, push and all, as config() reads them', () => {
    app().run(() => {
      expect(Config.get('app.name')).toBe('Oriel')
      expect(Config.get('app.missing', 'fallback')).toBe('fallback')
      expect(Config.has('services.stripe.key')).toBe(true)
      Config.set('services.stripe.secret', 'sk_test')
      Config.push('app.providers', 'B')
      expect(Config.get('services.stripe')).toEqual({ key: 'pk_test', secret: 'sk_test' })
      expect(Config.get('app.providers')).toEqual(['A', 'B'])
      expect(Object.keys(Config.all())).toEqual(['app', 'services'])
    })
  })

  test('prepend puts a value first; getMany reads several keys, with defaults', () => {
    app().run(() => {
      Config.prepend('app.providers', 'Z')
      Config.prepend('app.middleware', 'web')
      expect(Config.get('app.providers')).toEqual(['Z', 'A'])
      expect(Config.get('app.middleware')).toEqual(['web'])
      expect(Config.getMany(['app.name', 'app.nope'])).toEqual({ 'app.name': 'Oriel', 'app.nope': undefined })
      expect(Config.getMany({ 'app.name': 'x', 'app.nope': 'default' })).toEqual({ 'app.name': 'Oriel', 'app.nope': 'default' })
    })
  })

  test("string, integer, float, boolean and array return the value only when it has that type, as Laravel 12's", () => {
    app().run(() => {
      expect(Config.string('app.name')).toBe('Oriel')
      expect(Config.integer('app.port')).toBe(8940)
      expect(Config.float('app.ratio')).toBe(1.5)
      expect(Config.float('app.port')).toBe(8940)
      expect(Config.boolean('app.debug')).toBe(false)
      expect(Config.array('app.providers')).toEqual(['A'])
      expect(Config.array('services')).toEqual({ stripe: { key: 'pk_test' } })
      expect(Config.string('app.locale', 'en')).toBe('en')
      expect(() => Config.string('app.port')).toThrow('Configuration value for key [app.port] must be a string, number given.')
      expect(() => Config.integer('app.ratio')).toThrow('Configuration value for key [app.ratio] must be an integer, number given.')
      expect(() => Config.float('app.name')).toThrow('Configuration value for key [app.name] must be a float, string given.')
      expect(() => Config.boolean('app.missing')).toThrow('Configuration value for key [app.missing] must be a boolean, undefined given.')
      expect(() => Config.array('app.name')).toThrow('Configuration value for key [app.name] must be an array, string given.')
    })
  })

  test('swap() replaces the repository in the current container, as every facade', () => {
    const container = app()
    container.run(() => {
      Config.swap(new Repository({ app: { name: 'Swapped' } }))
      expect(Config.string('app.name')).toBe('Swapped')
    })
  })
})
