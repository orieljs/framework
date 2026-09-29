import {
  AllMailersFailedError,
  formatAddress,
  MailQueueUnavailableError,
  MissingRecipientError,
  normalizeAddress,
  normalizeAddresses,
  UnknownMailerError,
  UnknownMailTransportError,
  ViewFactoryUnavailableError,
} from '@orieljs/mail'
import { describe, expect, test } from 'vitest'

describe('errors', () => {
  test('UnknownMailerError and UnknownMailTransportError name what is missing', () => {
    const mailerError = new UnknownMailerError('marketing')
    expect(mailerError.kind).toBe('Server')
    expect(mailerError.status).toBe(500)
    expect(mailerError.message).toMatch(/marketing/)
    expect(mailerError.name).toBe('UnknownMailerError')

    const transportError = new UnknownMailTransportError('postmark')
    expect(transportError.kind).toBe('Server')
    expect(transportError.message).toMatch(/postmark/)
  })

  test('MissingRecipientError, MailQueueUnavailableError and ViewFactoryUnavailableError explain what to do', () => {
    expect(new MissingRecipientError().message).toMatch(/no recipients/i)
    expect(new MailQueueUnavailableError().message).toMatch(/Bus component/)
    expect(new ViewFactoryUnavailableError('emails.welcome').message).toMatch(/emails\.welcome/)
  })

  test('AllMailersFailedError lists the mailers and the last error', () => {
    const boom = new Error('boom')
    const error = new AllMailersFailedError(['smtp', 'log'], [boom])
    expect(error.message).toMatch(/smtp, log/)
    expect(error.message).toMatch(/boom/)
    expect(error.mailers).toEqual(['smtp', 'log'])
    expect(error.causes).toEqual([boom])
    expect(error.cause).toBe(boom)
  })

  test('every error is a real Error with the right kind', () => {
    for (const error of [
      new UnknownMailerError('x'),
      new UnknownMailTransportError('x'),
      new MissingRecipientError(),
      new MailQueueUnavailableError(),
      new ViewFactoryUnavailableError('x'),
      new AllMailersFailedError(['x'], []),
    ]) {
      expect(error).toBeInstanceOf(Error)
      expect(error.kind).toBe('Server')
      expect(error.status).toBe(500)
    }
  })
})

describe('address normalization', () => {
  test('a bare string becomes an Address with no name', () => {
    expect(normalizeAddress('ann@example.com')).toEqual({ address: 'ann@example.com' })
  })

  test('an Address passes through', () => {
    expect(normalizeAddress({ address: 'ann@example.com', name: 'Ann' })).toEqual({
      address: 'ann@example.com',
      name: 'Ann',
    })
  })

  test('an { email, name? } object (e.g. a User model) is normalized to { address, name }', () => {
    expect(normalizeAddress({ email: 'ann@example.com', name: 'Ann' })).toEqual({
      address: 'ann@example.com',
      name: 'Ann',
    })
    expect(normalizeAddress({ email: 'ann@example.com' })).toEqual({ address: 'ann@example.com', name: undefined })
  })

  test('normalizeAddresses accepts one, many, or none', () => {
    expect(normalizeAddresses(undefined)).toEqual([])
    expect(normalizeAddresses('ann@example.com')).toEqual([{ address: 'ann@example.com' }])
    expect(normalizeAddresses(['a@x.com', 'b@x.com'])).toEqual([{ address: 'a@x.com' }, { address: 'b@x.com' }])
  })

  test('formatAddress renders "Name <addr>", or just the address with no name', () => {
    expect(formatAddress({ address: 'ann@example.com', name: 'Ann' })).toBe('Ann <ann@example.com>')
    expect(formatAddress({ address: 'ann@example.com' })).toBe('ann@example.com')
  })
})
