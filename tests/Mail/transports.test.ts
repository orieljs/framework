import { LogManager as LogManagerToken, type Logger, type LogManager, type OutgoingMessage } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ArrayTransport, FailoverTransport, LogTransport, SmtpTransport, AllMailersFailedError } from '@orieljs/mail'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { smtpOptions } from '../../src/Oriel/Mail/transports/SmtpTransport'

const message: OutgoingMessage = {
  from: { address: 'hello@example.com', name: 'Example' },
  to: [{ address: 'ann@example.com', name: 'Ann' }],
  cc: [],
  bcc: [],
  replyTo: [],
  subject: 'Welcome',
  html: '<p>Hi Ann</p>',
  text: 'Hi Ann',
  attachments: [],
  headers: {},
}

describe('ArrayTransport', () => {
  test('accumulates sent messages and returns a generated messageId', async () => {
    const transport = new ArrayTransport()
    const sent = await transport.send(message)
    expect(sent.message).toBe(message)
    expect(sent.messageId).toMatch(/^[0-9a-f-]{36}$/)
    expect(transport.sent).toEqual([message])
  })

  test('flush() clears the recorded messages', async () => {
    const transport = new ArrayTransport()
    await transport.send(message)
    transport.flush()
    expect(transport.sent).toEqual([])
  })
})

describe('LogTransport', () => {
  afterEach(() => Container.setInstance(undefined))

  test('writes through LogManager.channel(name).info(...) when bound', async () => {
    const info = vi.fn()
    const channelLogger = { info } as unknown as Logger
    const manager = { channel: vi.fn(() => channelLogger) } as unknown as LogManager
    const container = new Container()
    container.instance(LogManagerToken, manager)
    Container.setInstance(container)

    await new LogTransport('mail').send(message)
    expect(manager.channel).toHaveBeenCalledWith('mail')
    expect(info).toHaveBeenCalledOnce()
    const dump = info.mock.calls[0]?.[0] as string
    expect(dump).toContain('To: Ann <ann@example.com>')
    expect(dump).toContain('Subject: Welcome')
    expect(dump).toContain('Hi Ann')
  })

  test('uses LogManager.info() directly when no channel is configured', async () => {
    const info = vi.fn()
    const manager = { info, channel: vi.fn() } as unknown as LogManager
    const container = new Container()
    container.instance(LogManagerToken, manager)
    Container.setInstance(container)

    await new LogTransport().send(message)
    expect(info).toHaveBeenCalledOnce()
    expect(manager.channel).not.toHaveBeenCalled()
  })

  test('falls back to console.log when LogManager is not bound', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    await new LogTransport().send(message)
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]?.[0]).toContain('Subject: Welcome')
    spy.mockRestore()
  })
})

describe('SmtpTransport', () => {
  test('maps an OutgoingMessage to nodemailer.sendMail() and returns its messageId', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: '<abc@smtp>' })
    const transport = new SmtpTransport({ host: 'smtp.test', port: 587 }, () => ({ sendMail }))

    const sent = await transport.send({
      ...message,
      cc: [{ address: 'cc@example.com' }],
      attachments: [{ name: 'a.txt', data: 'hi', mime: 'text/plain' }],
    })

    expect(sent.messageId).toBe('<abc@smtp>')
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Example <hello@example.com>',
        to: ['Ann <ann@example.com>'],
        cc: ['cc@example.com'],
        subject: 'Welcome',
        html: '<p>Hi Ann</p>',
        text: 'Hi Ann',
        attachments: [{ filename: 'a.txt', path: undefined, content: 'hi', contentType: 'text/plain' }],
      }),
    )
  })

  /** The options SmtpTransport's own factory gives nodemailer.createTransport for `config`. */
  const nodemailerOptions = (config: Parameters<typeof smtpOptions>[0]) => smtpOptions(config)

  test('port 465 with no encryption is left to TLS: secure is never false, so nodemailer speaks TLS on 465', () => {
    const options = nodemailerOptions({ host: 'smtp.test', port: 465 })
    expect(options.secure).toBeUndefined()
    expect(options.requireTLS).toBeUndefined()
  })

  test("an explicit 'ssl' still wins", () => {
    expect(nodemailerOptions({ host: 'smtp.test', port: 2525, encryption: 'ssl' }).secure).toBe(true)
  })

  test("'tls' on port 465 uses TLS from the start, as Laravel's smtps", () => {
    const options = nodemailerOptions({ host: 'smtp.test', port: 465, encryption: 'tls' })
    expect(options.secure).toBe(true)
  })

  test("'tls' requires STARTTLS", () => {
    const options = nodemailerOptions({ host: 'smtp.test', port: 587, encryption: 'tls' })
    expect(options.secure).toBe(false)
    expect(options.requireTLS).toBe(true)
  })

  test('the injected factory receives the config, so the real driver only ever uses nodemailer.createTransport', async () => {
    const factory = vi.fn().mockReturnValue({ sendMail: vi.fn().mockResolvedValue({ messageId: 'x' }) })
    const config = { host: 'smtp.test', port: 2525, encryption: 'tls' as const, username: 'u', password: 'p' }
    await new SmtpTransport(config, factory).send(message)
    expect(factory).toHaveBeenCalledWith(config)
  })
})

describe('FailoverTransport', () => {
  test('uses the first transport that succeeds', async () => {
    const failing = { send: vi.fn().mockRejectedValue(new Error('down')) }
    const working = { send: vi.fn().mockResolvedValue({ messageId: 'ok', message }) }
    const transport = new FailoverTransport([failing, working], ['smtp', 'log'])
    expect(await transport.send(message)).toEqual({ messageId: 'ok', message })
    expect(failing.send).toHaveBeenCalledOnce()
    expect(working.send).toHaveBeenCalledOnce()
  })

  test('throws AllMailersFailedError naming every mailer when all fail', async () => {
    const a = { send: vi.fn().mockRejectedValue(new Error('a down')) }
    const b = { send: vi.fn().mockRejectedValue(new Error('b down')) }
    const transport = new FailoverTransport([a, b], ['smtp', 'log'])
    await expect(transport.send(message)).rejects.toThrow(AllMailersFailedError)
    await expect(transport.send(message)).rejects.toThrow(/smtp, log/)
  })
})
