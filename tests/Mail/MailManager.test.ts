import { ConfigRepository, type Mailable, type OutgoingMessage } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  ArrayTransport,
  MailManager,
  UnknownMailerError,
  UnknownMailTransportError,
} from '@orieljs/mail'
import { describe, expect, test } from 'vitest'

class MemoryConfig implements ConfigRepository {
  constructor(private items: Record<string, unknown> = {}) {}
  has(k: string) {
    return k in this.items
  }
  get<T>(k: string, d?: T) {
    return (
      k.split('.').reduce<unknown>((v, part) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[part] : undefined), this.items) ?? d
    ) as T
  }
  set(k: string | Record<string, unknown>, v?: unknown) {
    if (typeof k === 'string') this.items[k] = v
    else Object.assign(this.items, k)
  }
  push() {}
  all() {
    return this.items
  }
}

const mailable: Mailable = {
  envelope: async () => ({ subject: 'Hi', to: [{ address: 'ann@example.com' }] }),
  content: async () => ({ htmlString: '<p>Hi</p>' }),
}

function boot(config: Record<string, unknown>): { container: Container; manager: MailManager } {
  const container = new Container()
  container.instance(ConfigRepository, new MemoryConfig(config))
  const manager = new MailManager(container)
  return { container, manager }
}

const baseConfig = {
  mail: {
    default: 'array',
    mailers: {
      array: { transport: 'array' },
      log: { transport: 'log' },
      smtp: { transport: 'smtp', host: '127.0.0.1', port: 2525 },
      failover: { transport: 'failover', mailers: ['smtp', 'log'] },
    },
    from: { address: 'hello@example.com', name: 'Example' },
  },
}

describe('mailer resolution', () => {
  test('mailer() with no name uses mail.default, and the manager actually delivers', async () => {
    const { manager } = boot(baseConfig)
    let captured: ArrayTransport | undefined
    manager.extend('array', () => (captured = new ArrayTransport()))
    await manager.send(mailable)
    expect(captured?.sent).toHaveLength(1)
    expect(captured?.sent[0]).toMatchObject({ subject: 'Hi', from: { address: 'hello@example.com', name: 'Example' } })
  })

  test('mailer(name) is cached: the same instance is returned every time', () => {
    const { manager } = boot(baseConfig)
    expect(manager.mailer('array')).toBe(manager.mailer('array'))
  })

  test('an unconfigured mailer name throws UnknownMailerError', () => {
    const { manager } = boot(baseConfig)
    expect(() => manager.mailer('spanner')).toThrow(UnknownMailerError)
  })

  test('an unsupported transport throws UnknownMailTransportError', () => {
    const { manager } = boot({ mail: { mailers: { weird: { transport: 'carrier-pigeon' } }, from: baseConfig.mail.from } })
    expect(() => manager.mailer('weird')).toThrow(UnknownMailTransportError)
  })
})

describe('extend()', () => {
  test('registers a custom transport driver used by config.transport', async () => {
    const { manager } = boot({
      mail: { mailers: { custom: { transport: 'postmark' } }, from: baseConfig.mail.from },
    })
    let sent: unknown
    manager.extend('postmark', () => ({
      send: async (message: OutgoingMessage) => {
        sent = message
        return { messageId: 'postmark-1', message }
      },
    }))
    await manager.mailer('custom').send(mailable)
    expect(sent).toMatchObject({ subject: 'Hi' })
  })
})

describe('failover', () => {
  test('builds each named sub-mailer and tries them in order', async () => {
    const { manager } = boot(baseConfig)
    const attempts: string[] = []
    manager.extend('smtp', () => ({
      send: async () => {
        attempts.push('smtp')
        throw new Error('smtp down')
      },
    }))
    manager.extend('log', () => ({
      send: async (message: OutgoingMessage) => {
        attempts.push('log')
        return { messageId: 'log-1', message }
      },
    }))
    const sent = await manager.mailer('failover').send(mailable)
    expect(attempts).toEqual(['smtp', 'log'])
    expect(sent?.messageId).toBe('log-1')
  })
})
