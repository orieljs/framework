import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BufferedConsoleOutput, Kernel, MakeListenerCommand, MakeMailCommand, MakeNotificationCommand, QueuedConsoleInput, type Command } from '@orieljs/console'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string
let app: Container

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-queued-stubs-'))
  app = new Container()
  app.instance(Application, { appPath: (p = '') => join(base, 'app', p) } as unknown as Application)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

async function generate(command: new () => Command, argv: string[], file: string): Promise<string> {
  const kernel = new Kernel(app, { output: new BufferedConsoleOutput(), input: new QueuedConsoleInput() })
  kernel.register(command)
  expect(await kernel.handle(argv)).toBe(0)
  return readFileSync(join(base, file), 'utf8')
}

test('make:notification writes a queued notification: implements ShouldQueue with its marker', async () => {
  expect(await generate(MakeNotificationCommand, ['make:notification', 'InvoicePaid'], 'app/Notifications/InvoicePaid.ts')).toBe(
    `import { MailMessage, Notification } from '@orieljs/framework'
import type { Notifiable, ShouldQueue } from '@orieljs/framework/contracts'

export class InvoicePaid extends Notification implements ShouldQueue {
  /** Sent by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to send it right away. */
  readonly shouldQueue = true

  via(_notifiable: Notifiable): string[] {
    return ['mail']
  }

  toMail(_notifiable: Notifiable): MailMessage {
    return new MailMessage()
      .line('The introduction to the notification.')
      .action('Notification Action', '/')
      .line('Thank you for using our application!')
  }

  toArray(_notifiable: Notifiable): Record<string, unknown> {
    return {}
  }
}
`,
  )
})

test('make:mail writes a queued mailable: implements ShouldQueue with its marker', async () => {
  expect(await generate(MakeMailCommand, ['make:mail', 'OrderShipped'], 'app/Mail/OrderShipped.ts')).toBe(
    `import { Mailable } from '@orieljs/framework'
import type { Content, Envelope, ShouldQueue } from '@orieljs/framework/contracts'

export class OrderShipped extends Mailable implements ShouldQueue {
  /** Sent by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to send it right away. */
  readonly shouldQueue = true

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'order-shipped' }
  }
}
`,
  )
})

test('make:listener --queued writes a queued listener: implements ShouldQueue with its marker', async () => {
  expect(await generate(MakeListenerCommand, ['make:listener', 'SendShipmentNotification', '--event=OrderShipped', '--queued'], 'app/Listeners/SendShipmentNotification.ts')).toBe(
    `import { OrderShipped } from '../Events/OrderShipped'
import type { ShouldQueue } from '@orieljs/framework/contracts'

export class SendShipmentNotification implements ShouldQueue {
  static listensTo = OrderShipped

  /** Run by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to run it right away. */
  readonly shouldQueue = true

  async handle(_event: OrderShipped): Promise<void> {
    //
  }
}
`,
  )
})

test('make:listener --queued without --event writes a queued listener for discovery to name', async () => {
  expect(await generate(MakeListenerCommand, ['make:listener', 'AuditLogin', '--queued'], 'app/Listeners/AuditLogin.ts')).toBe(
    `import type { ShouldQueue } from '@orieljs/framework/contracts'

export class AuditLogin implements ShouldQueue {
  // Name the event class (or event name) this listener handles, so app/Listeners discovery registers it:
  // static listensTo = OrderShipped

  /** Run by the queue worker (node oriel queue:work): remove this line and \`implements ShouldQueue\` to run it right away. */
  readonly shouldQueue = true

  async handle(_event: unknown): Promise<void> {
    //
  }
}
`,
  )
})
