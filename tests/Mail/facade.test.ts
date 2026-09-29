import { ConfigRepository, MailManager as MailManagerToken, type Mailable } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { ArrayTransport, Mail, MailManager } from '@orieljs/mail'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const mailable: Mailable = {
  envelope: async () => ({ subject: 'Hi', to: [{ address: 'ann@example.com' }] }),
  content: async () => ({ htmlString: '<p>Hi</p>' }),
}

test('the Mail facade proxies to the resolved MailManager', async () => {
  const container = new Container()
  container.instance(
    ConfigRepository,
    new Repository({
      mail: { default: 'array', mailers: { array: { transport: 'array' } }, from: { address: 'hello@example.com' } },
    }),
  )
  const manager = new MailManager(container)
  container.instance(MailManagerToken, manager)
  Container.setInstance(container)

  let captured: ArrayTransport | undefined
  manager.extend('array', () => (captured = new ArrayTransport()))
  await Mail.send(mailable)
  expect(captured?.sent).toHaveLength(1)
})
