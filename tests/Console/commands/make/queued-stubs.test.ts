import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  app.instance(Application, {
    appPath: (p = '') => join(base, 'app', p),
    resourcePath: (p = '') => join(base, 'resources', p),
  } as unknown as Application)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

let output: BufferedConsoleOutput

async function generate(command: new () => Command, argv: string[], file: string): Promise<string> {
  output = new BufferedConsoleOutput()
  const kernel = new Kernel(app, { output, input: new QueuedConsoleInput() })
  kernel.register(command)
  expect(await kernel.handle(argv)).toBe(0)
  return readFileSync(join(base, file), 'utf8')
}

test('make:notification writes a queued notification: implements ShouldQueue with its marker', async () => {
  expect(await generate(MakeNotificationCommand, ['make:notification', 'InvoicePaid'], 'app/Notifications/InvoicePaid.ts')).toBe(
    `import { MailMessage, Notification, url } from '@orieljs/framework'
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
      .action('Notification Action', url('/'))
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
    return { view: 'mail.order-shipped' }
  }
}
`,
  )
})

test('make:mail writes the view the mailable renders, as Laravel\'s --view: resources/views/mail/<name>.tsx', async () => {
  await generate(MakeMailCommand, ['make:mail', 'OrderShipped'], 'app/Mail/OrderShipped.ts')
  expect(readFileSync(join(base, 'resources/views/mail/order-shipped.tsx'), 'utf8')).toBe(
    `/** The OrderShipped mail's HTML. The mailable's \`with\` data arrives as props. */
export default function OrderShipped() {
  return (
    <div>
      <p>The body of your message.</p>
    </div>
  )
}
`,
  )
  expect(output.stdout).toBe(
    `Mail [${join(base, 'app/Mail/OrderShipped.ts')}] created successfully.\n` +
      `View [${join(base, 'resources/views/mail/order-shipped.tsx')}] created successfully.\n`,
  )
})

test('make:mail names nested views by their folders, and --view picks the view', async () => {
  const nested = await generate(MakeMailCommand, ['make:mail', 'Orders/InvoicePaid'], 'app/Mail/Orders/InvoicePaid.ts')
  expect(nested).toContain(`return { view: 'mail.orders.invoice-paid' }`)
  expect(existsSync(join(base, 'resources/views/mail/orders/invoice-paid.tsx'))).toBe(true)

  const chosen = await generate(MakeMailCommand, ['make:mail', 'Welcome', '--view=emails.welcome'], 'app/Mail/Welcome.ts')
  expect(chosen).toContain(`return { view: 'emails.welcome' }`)
  expect(readFileSync(join(base, 'resources/views/emails/welcome.tsx'), 'utf8')).toContain('export default function Welcome()')
})

test('a view that already exists is left alone and reported, as Laravel; the mailable is still written', async () => {
  mkdirSync(join(base, 'resources/views/mail'), { recursive: true })
  writeFileSync(join(base, 'resources/views/mail/order-shipped.tsx'), 'export default () => <p>mine</p>\n')
  await generate(MakeMailCommand, ['make:mail', 'OrderShipped'], 'app/Mail/OrderShipped.ts')
  expect(readFileSync(join(base, 'resources/views/mail/order-shipped.tsx'), 'utf8')).toBe('export default () => <p>mine</p>\n')
  expect(output.stderr).toBe(`View [${join(base, 'resources/views/mail/order-shipped.tsx')}] already exists.\n`)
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
