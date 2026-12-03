# Mail

Each kind of email your app sends is a mailable class, with a TSX view for its HTML. Oriel sends it over SMTP, writes
it to the log, or queues it for a worker.

## Introduction

Oriel sends mail over SMTP with [Nodemailer](https://nodemailer.com), which a new app lists in its dependencies. A new
app writes every mail to its log instead of sending it, so you can work on your mail before you set up a mail server.

### Configuration

The mail settings are in `config/mail.ts`. Each entry of `mailers` is a mailer with its own transport, and `default`
names the one your app uses:

```ts title="config/mail.ts"
import { env } from '@orieljs/framework'

export default {
  default: env('MAIL_MAILER', 'log'),
  mailers: {
    smtp: {
      transport: 'smtp',
      host: env('MAIL_HOST', '127.0.0.1'),
      port: Number(env('MAIL_PORT', 2525)),
      encryption: env('MAIL_ENCRYPTION'),
      username: env('MAIL_USERNAME'),
      password: env('MAIL_PASSWORD'),
    },
    log: { transport: 'log', channel: env('MAIL_LOG_CHANNEL') },
    array: { transport: 'array' },
    failover: { transport: 'failover', mailers: ['smtp', 'log'] },
  },
  from: { address: env('MAIL_FROM_ADDRESS', 'hello@example.com'), name: env('MAIL_FROM_NAME', 'Oriel') },
}
```

Oriel has four transports:

- `smtp` sends the mail to an SMTP server: `host`, `port`, and `username` and `password` when the server asks for
  them. On port 465 it speaks TLS from the start, and elsewhere it uses STARTTLS when the server offers it, with no
  setting. `encryption` (`MAIL_ENCRYPTION`) overrides that: `'ssl'` for TLS from the start on another port, `'tls'` to
  refuse a server that doesn't offer STARTTLS.
- `log` writes each mail to your log, through the channel `channel` names, or your default channel.
- `array` keeps the mails in memory, in the app's process, and sends nothing.
- `failover` tries the mailers of its `mailers` list in turn (see [Failover configuration](#failover-configuration)).

To send real mail, set `MAIL_MAILER=smtp` and the `MAIL_*` variables of your mail server in `.env`. The `smtp`
transport sends through `nodemailer`, which a new app lists in its dependencies; an app made before 0.1.0-alpha.16
installs it with `npm install nodemailer`. It's loaded when the first mail goes out, so an app that only logs its mail
never needs it. Without it, an app whose default mailer sends by SMTP (itself or through `failover`) logs a warning at
boot, and `node oriel about` shows it.

> [!NOTE]
> Laravel also has transports for Mailgun, Postmark, Resend, Amazon SES and `sendmail`, and a `roundrobin` mailer.
> Oriel has `smtp`, `log`, `array` and `failover`. Most mail services accept SMTP, and you can add a transport of your
> own: see [Custom transports](#custom-transports).

### Failover configuration

A failover mailer tries each mailer of its list, in order, until one sends the mail. The `failover` mailer of a new
app tries `smtp`, then `log`, so a mail your SMTP server refuses still lands in your log. To use it, set
`MAIL_MAILER=failover`.

When every mailer fails, sending throws an `AllMailersFailedError` that names them and carries the last error.

## Generating mailables

Each kind of email your app sends is a mailable class in `app/Mail`. `make:mail` writes one, with its view:

```sh
node oriel make:mail OrderShipped
```

It writes `app/Mail/OrderShipped.ts`, and the view `resources/views/mail/order-shipped.tsx`, which the mailable
names `mail.order-shipped`. `--view=mail.orders.shipped` gives the view another name, and so another file. A view
that already exists is left alone. `--force` writes the class again over an existing one.

## Writing mailables

A mailable has three methods: `envelope()` gives the subject and, if you like, the sender and the recipients;
`content()` names the view; `attachments()` lists the files to attach. Each may be async. Here is `make:mail`'s
mailable, without the line that queues it (see [Queueing mail](#queueing-mail)):

```ts title="app/Mail/OrderShipped.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'

export class OrderShipped extends Mailable {
  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped' }
  }
}
```

The envelope and the content are plain objects, typed by the `Envelope` and `Content` contracts.

### Configuring the sender

#### Using the envelope

The envelope's `from` is the sender, and `replyTo` the addresses a reply goes to:

```ts
export class OrderShipped extends Mailable {
  override async envelope(): Promise<Envelope> {
    return {
      from: { address: 'jeffrey@example.com', name: 'Jeffrey Way' },
      replyTo: [{ address: 'taylor@example.com', name: 'Taylor Otwell' }],
      subject: 'Order Shipped',
    }
  }
}
```

An address is a string (`'jeffrey@example.com'`), an `{ address, name }` object, or anything with an `email` and a
`name`, such as a `User`.

#### Using a global `from` address

A mailable that gives no `from` is sent from the `from` address of `config/mail.ts`. A new app reads it from
`MAIL_FROM_ADDRESS` and `MAIL_FROM_NAME`, the second of which its `.env` sets to your app's name:

```ts
const mail = {
  from: { address: env('MAIL_FROM_ADDRESS', 'hello@example.com'), name: env('MAIL_FROM_NAME', 'Oriel') },
}
```

There is no global reply-to address: give `replyTo` in the envelope.

### Configuring the view

The content's `view` names the TSX view that renders the mail's HTML, with the dots and folders of every other view:
`mail.order-shipped` is `resources/views/mail/order-shipped.tsx`.

```ts
export class OrderShipped extends Mailable {
  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped' }
  }
}
```

A mail view is a [view](views.md) like any other, a component that returns the mail's HTML:

```tsx title="resources/views/mail/order-shipped.tsx"
/** The OrderShipped mail's HTML. The mailable's `with` data arrives as props. */
export default function OrderShipped() {
  return (
    <div>
      <p>The body of your message.</p>
    </div>
  )
}
```

Most mail clients don't load stylesheets, so a mail view keeps its styles inline, in `style` attributes.

#### Plain text emails

`textString` gives the plain-text part of the mail, beside the HTML:

```ts
declare const order: Order
// ---cut---
const content: Content = {
  view: 'mail.order-shipped',
  textString: `Your order ${order.name} has shipped.`,
}
```

`text` names a view for the plain text instead. A TSX view escapes `&`, `<` and `>` as HTML does, so a text view
returns its text through [`raw()`](helpers.md#raw), or use `textString`. Without a `view`, `htmlString` gives the HTML
itself.

### View data

The content's `with` passes data to the view, which receives it as its props. Take the data in the mailable's
constructor:

```ts title="app/Mail/OrderShipped.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'
import type { Order } from '../Models/Order'

export class OrderShipped extends Mailable {
  constructor(public order: Order) {
    super()
  }

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped', with: { order: this.order } }
  }
}
```

```tsx title="resources/views/mail/order-shipped.tsx"
import type { Order } from '../../../app/Models/Order'

export default function OrderShipped({ order }: { order: Order }) {
  return (
    <div>
      <p>Price: {order.price}</p>
    </div>
  )
}
```

You can shape the data for the view first:

```ts
declare const order: Order
// ---cut---
const content: Content = {
  view: 'mail.order-shipped',
  with: { orderName: order.name, orderPrice: order.price },
}
```

> [!NOTE]
> Laravel passes a mailable's public properties to its view without being asked. Oriel passes only what `with`
> holds, so the view's props are the ones you list.

### Attachments

`attachments()` returns the files to attach. Each has a `name`, the file name the recipient sees, and either a `path`
to read it from or its `data`, with a `mime` type if you like:

```ts
export class OrderShipped extends Mailable {
  override async attachments(): Promise<Attachment[]> {
    return [
      { name: 'invoice.pdf', path: '/path/to/invoice.pdf', mime: 'application/pdf' },
      { name: 'notes.txt', data: 'Leave the parcel at the door.' },
    ]
  }
}
```

`data` is a string or bytes. To attach a file from a storage disk, read its bytes there:

```ts
export class OrderShipped extends Mailable {
  override async attachments(): Promise<Attachment[]> {
    return [{ name: 'invoice.pdf', data: await Storage.disk('s3').getBytes('invoices/1.pdf') }]
  }
}
```

The `log` mailer leaves attachments out of the log.

> [!NOTE]
> Laravel builds attachments with `Attachment::fromPath()` and its other methods, and also has inline attachments,
> attachable objects and custom headers. Oriel's attachments are plain objects, and a mailable has no inline
> attachments and no headers. The envelope's `tags` and `metadata` are typed, but no transport sends them.

## Sending mail

`Mail.to()` takes the recipients, and `send()` the mailable:

```ts title="app/Http/Controllers/OrderShipmentController.ts"
import { Mail, redirect, request } from '@orieljs/framework'
import { OrderShipped } from '../../Mail/OrderShipped'
import { Order } from '../../Models/Order'
import type { User } from '../../Models/User'
import { Controller } from './Controller'

export class OrderShipmentController extends Controller {
  async store() {
    const order = await Order.findOrFail(request().integer('order_id'))

    // Ship the order...

    const user = (await request().user<User>())!
    await Mail.to(user).send(new OrderShipped(order))

    return redirect('/orders')
  }
}
```

The route to `store()` has the `auth` middleware, so the request has a user. `Mail.to()` takes an address, a user, or
a list of them; a user gives its `email` and `name`. `cc()` and `bcc()` add more recipients:

```ts
declare const user: User
declare const moreUsers: User[]
declare const evenMoreUsers: User[]
declare const order: Order
// ---cut---
await Mail.to(user).cc(moreUsers).bcc(evenMoreUsers).send(new OrderShipped(order))
```

A mailable may also name its recipients in its envelope's `to`, `cc` and `bcc`; `Mail.send(mailable)` then sends it
to them. `Mail.to()` replaces the envelope's `to`, and `cc()` and `bcc()` add to the envelope's. With no recipient at
all, sending throws a `MissingRecipientError`.

#### Looping over recipients

`Mail.to()` doesn't change the mailable, so one mailable can go to each recipient of a list:

```ts
declare const order: Order
// ---cut---
const mail = new OrderShipped(order)

for (const recipient of ['taylor@example.com', 'dries@example.com']) {
  await Mail.to(recipient).send(mail)
}
```

#### Sending mail via a specific mailer

`Mail.mailer()` sends through another mailer of `config/mail.ts`:

```ts
declare const user: User
declare const order: Order
// ---cut---
await Mail.mailer('smtp').to(user).send(new OrderShipped(order))
```

### Queueing mail

#### Queueing a mail message

Sending mail over SMTP can take a second or more. `queue()` puts the mail on the [queue](queues.md) instead, and a
worker sends it in the background:

```ts
declare const user: User
declare const order: Order
// ---cut---
await Mail.to(user).queue(new OrderShipped(order))
```

The mailable travels to the worker with its fields; a model in a field travels as its key, and the worker reads it
again from the database.

#### Delayed message queueing

`later()` queues the mail to go after a number of seconds:

```ts
declare const user: User
declare const order: Order
// ---cut---
await Mail.to(user).later(10 * 60, new OrderShipped(order))
```

Laravel's `later()` also takes a date; Oriel's takes seconds.

#### Pushing to specific queues

A mailable's `connection` and `queue` fields choose the queue connection and the queue its job goes on:

```ts title="app/Mail/OrderShipped.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope } from '@orieljs/framework/contracts'

export class OrderShipped extends Mailable {
  readonly connection = 'redis'
  readonly queue = 'emails'

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped' }
  }
}
```

Its `delay`, `tries`, `backoff` and `timeout` fields go to the job too, and its `failed()`, `retryUntil()` and
`middleware()` run as the job's.

#### Queueing by default

A mailable that should always be queued says so with a field, `readonly shouldQueue = true`, as `make:mail` writes
it. `send()` then queues it:

```ts title="app/Mail/OrderShipped.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope, ShouldQueue } from '@orieljs/framework/contracts'

export class OrderShipped extends Mailable implements ShouldQueue {
  /** Sent by the queue worker (node oriel queue:work): remove this line and `implements ShouldQueue` to send it right away. */
  readonly shouldQueue = true

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped' }
  }
}
```

> [!NOTE]
> In Laravel, implementing the `ShouldQueue` interface queues a mailable. TypeScript interfaces are gone when your
> app runs, so Oriel looks for the `shouldQueue` field instead; `implements ShouldQueue` makes TypeScript ask for it.
> A mailable is also queued when it sets any of the queue fields above (`connection`, `queue`, `delay`, `tries`,
> `backoff`, `timeout`) or has a `uniqueId()` or `retryUntil()` method.

#### Sending a queued mailable now

`sendNow()` sends a mail at once, in the current process, even when its mailable would be queued:

```ts
declare const user: User
declare const order: Order
// ---cut---
await Mail.to(user).sendNow(new OrderShipped(order))
```

`Mail.sendNow()` does the same for a mailable that names its recipients in its envelope.

#### Unique mailables

A queued mailable with a `uniqueId()` method isn't queued again while the same mail is still on the queue: the
second `send()` is dropped. The same mail means the same mailable class, the same `uniqueId()`, and the same
recipients given with `Mail.to()`, `cc()` and `bcc()`:

```ts title="app/Mail/OrderShipped.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope, ShouldQueue } from '@orieljs/framework/contracts'
import type { Order } from '../Models/Order'

export class OrderShipped extends Mailable implements ShouldQueue {
  readonly shouldQueue = true

  constructor(public order: Order) {
    super()
  }

  uniqueId(): number {
    return this.order.id
  }

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Shipped' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-shipped', with: { order: this.order } }
  }
}
```

```ts
declare const order: Order
// ---cut---
await Mail.to('ann@example.com').send(new OrderShipped(order))
await Mail.to('ann@example.com').send(new OrderShipped(order)) // dropped: the first is still queued
await Mail.to('bo@example.com').send(new OrderShipped(order)) // queued: another recipient
```

The claim is a cache lock, so a unique mailable needs a working cache store: your default store, or the one that a
`uniqueVia()` method names. It lasts until the mail is sent or has failed for good, or `uniqueFor` seconds at most when
you set it; with `uniqueUntilProcessing = true`, it goes as soon as the worker starts on the mail. [Unique
jobs](queues.md#unique-jobs) has the details.

> [!WARNING]
> A mailable that names its recipients only in its envelope is a duplicate by its `uniqueId()` alone: the same order
> mailed to another customer is dropped. Put the recipient in the `uniqueId()`, as
> `` `${this.order.id}:${this.order.user_id}` ``, or address the mail with `Mail.to()`.

> [!NOTE]
> Laravel puts a queued mailable straight on the queue, so `ShouldBeUnique` has no effect on it. Oriel's queued
> mailables take the unique lock as jobs do, and a duplicate counts only for the same recipients.

#### Queued email failures

When a queued mail has failed every attempt, the mailable's `failed()` method runs, with the error:

```ts title="app/Mail/OrderDelayed.ts"
import { Mailable } from '@orieljs/framework'
import type { Content, Envelope, ShouldQueue } from '@orieljs/framework/contracts'

export class OrderDelayed extends Mailable implements ShouldQueue {
  readonly shouldQueue = true

  override async envelope(): Promise<Envelope> {
    return { subject: 'Order Delayed' }
  }

  override async content(): Promise<Content> {
    return { view: 'mail.order-delayed' }
  }

  async failed(error: unknown): Promise<void> {
    // ...
  }
}
```

The failed job is stored with the mailable's class name, as `queue:failed` shows it.

## Rendering mailables

`renderContent()` renders a mailable's content without sending it, and returns its `html` and `text`:

```ts
declare const order: Order
// ---cut---
const { html, text } = await renderContent(await new OrderShipped(order).content())
```

### Previewing mailables in the browser

To look at a mail while you design it, return its HTML from a route. A string is sent as an HTML page:

```ts title="routes/web.ts"
import { renderContent, Route } from '@orieljs/framework'
import { OrderShipped } from '../app/Mail/OrderShipped'
import { Order } from '../app/Models/Order'

Route.get('/mailable', async () => {
  const order = await Order.findOrFail(1)
  const { html } = await renderContent(await new OrderShipped(order).content())

  return html
})
```

> [!NOTE]
> Laravel renders a mailable you return from a route. Oriel sends a returned mailable as JSON, like any other object,
> so render it first, as above.

## Mail events

Each message dispatches two [events](events.md), as in Laravel: `MessageSending` before it goes, and `MessageSent`
once the transport has taken it. Each has the `message` (its addresses, subject, HTML and text, which a
`MessageSending` listener may change) and `data.mailable`; `MessageSent` has what the transport returned, `sent`. A
`MessageSending` listener that returns `false` stops the message, and `sendNow()` then resolves `undefined`:

```ts title="app/Providers/AppServiceProvider.ts"
import { Event, MessageSending, ServiceProvider } from '@orieljs/framework'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    Event.listen(MessageSending, (event: MessageSending) => {
      if (event.message.to.some((address) => address.address.endsWith('@example.test'))) return false
      return undefined
    })
  }
}
```

A queued mailable dispatches them on the worker, when it's sent. `Mail.fake()` sends nothing, so it dispatches neither.

## Testing

`Mail.fake()` swaps the mailer for a fake that sends nothing and records each mail. Its assertions check what your
code sent or queued:

```ts title="tests/Feature/OrderShipment.test.ts"
// @filename: tests/TestCase.ts
import { TestCase as BaseTestCase } from '@orieljs/framework/testing'
export class TestCase extends BaseTestCase {}
// ---cut---
import { Mail } from '@orieljs/framework'
import { test } from 'vitest'
import { OrderShipped } from '../../app/Mail/OrderShipped'
import { TestCase } from '../TestCase'

const t = TestCase.boot()

test('orders can be shipped', async () => {
  const mail = Mail.fake()

  await t.post('/orders/1/shipment')

  mail.assertSent(OrderShipped, (mailable, record) => record.hasTo('taylor@example.com'))
  mail.assertSent(OrderShipped, 1)
  mail.assertNotQueued(OrderShipped)
})
```

A mailable that would be queued counts as queued, not sent: check it with `assertQueued()`. The fake also has
`assertNotSent()`, `assertNothingSent()`, `assertSentCount()`, `assertNothingQueued()`, `assertQueuedCount()`,
`assertOutgoingCount()` and `assertNothingOutgoing()`, and `sent()` and `queued()` return the mailables. Each record
has `hasTo()`, `hasCc()`, `hasBcc()` and `hasSubject()`. Nothing is rendered, so the fake doesn't check your views.

## Mail and local development

A new app's `MAIL_MAILER` is `log`, so every mail is written to `storage/logs/oriel.log`, with its recipients, its
subject and its text (or its HTML without the tags). With `MAIL_LOG_CHANNEL=mail`, the mails go to
`storage/logs/mail.log` instead, the `mail` channel of `config/logging.ts`. The links in your mails, such as a password
reset link, are in there.

To see your mails as a mail client shows them, run a local SMTP server that catches mail, such as Mailpit, and set
`MAIL_MAILER=smtp` with its host and port.

## Custom transports

A transport is a class with a `send()` method, which receives the message, with its addresses, subject, HTML, text
and attachments, and returns the sent message's id:

```ts title="app/Mail/Transports/HttpApiTransport.ts"
import { randomUUID } from 'node:crypto'
import type { MailTransport, OutgoingMessage, SentMessage } from '@orieljs/framework/contracts'

export class HttpApiTransport implements MailTransport {
  constructor(private readonly key: string) {}

  async send(message: OutgoingMessage): Promise<SentMessage> {
    // Send message.from, message.to, message.subject, message.html, ... with the service's API.

    return { messageId: randomUUID(), message }
  }
}
```

Register it with `Mail.extend()` in a service provider's `boot()`. The callback receives the mailer's entry of
`config/mail.ts`:

```ts title="app/Providers/AppServiceProvider.ts"
// @filename: app/Mail/Transports/HttpApiTransport.ts
import type { MailTransport } from '@orieljs/framework/contracts'
export declare class HttpApiTransport implements MailTransport {
  constructor(key: string)
  send: MailTransport['send']
}
// ---cut---
import { Mail, ServiceProvider } from '@orieljs/framework'
import { HttpApiTransport } from '../Mail/Transports/HttpApiTransport'

export class AppServiceProvider extends ServiceProvider {
  override boot(): void {
    Mail.extend('http-api', (config) => new HttpApiTransport(String(config.key)))
  }
}
```

Then add a mailer that uses it to `config/mail.ts`: `api: { transport: 'http-api', key: env('MAIL_API_KEY') }`.
