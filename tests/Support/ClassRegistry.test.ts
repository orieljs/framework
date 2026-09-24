import { ClassRegistry } from '@orieljs/support'
import { expect, test } from 'vitest'

class SendInvoice {}

test('registers under the class name by default and resolves both ways', () => {
  const r = new ClassRegistry()
  expect(r.register(SendInvoice)).toBe('SendInvoice')
  expect(r.resolve('SendInvoice')).toBe(SendInvoice)
  expect(r.nameOf(SendInvoice)).toBe('SendInvoice')
  expect(r.has('SendInvoice')).toBe(true)
})

test('re-registering the same class is idempotent', () => {
  const r = new ClassRegistry()
  r.register(SendInvoice)
  expect(r.register(SendInvoice)).toBe('SendInvoice')
})

test('rejects name collisions between different classes', () => {
  const r = new ClassRegistry()
  r.register(SendInvoice)
  const Other = class SendInvoice {}
  expect(() => r.register(Other)).toThrow(/already registered/)
  expect(r.register(Other, 'Billing.SendInvoice')).toBe('Billing.SendInvoice')
})

test('anonymous classes need an explicit name; unknown names throw', () => {
  const r = new ClassRegistry()
  expect(() => r.register(class {})).toThrow(/explicit name/)
  expect(() => r.resolve('Nope')).toThrow(/No class registered as "Nope"/)
})
