import { DatabaseNotification, HasUlids, HasUuids, Model, ModelNotFoundError, ModelRegistry, RouteModelResolverImpl } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class Invoice extends HasUuids(Model) {
  protected override table = 'binding_uuid_invoices'
  protected override guarded: string[] = []
}

class Ticket extends HasUlids(Model) {
  protected override table = 'binding_ulid_tickets'
  protected override guarded: string[] = []
}

/** The same model as `user.notifications()` returns, on this file's own table. */
class BindingNotification extends DatabaseNotification {
  protected override table: string | undefined = 'binding_uuid_notifications'
}

const MALFORMED = ['not-a-uuid', '123', 'a0a2a2d2-0b87-4a18-83f2-2529882be2dz', "1' or '1'='1"]

describeEachDriver('a malformed unique id is a 404 without a query', (driver, config) => {
  let t: TestDatabase
  let resolver: RouteModelResolverImpl
  let invoice: Invoice
  let ticket: Ticket

  beforeAll(async () => {
    t = useDatabase(driver, config())
    for (const table of ['binding_uuid_invoices', 'binding_ulid_tickets', 'binding_uuid_notifications']) await t.schema.dropIfExists(table)
    await t.schema.create('binding_uuid_invoices', (table) => {
      table.uuid('id').primary()
      table.string('number')
      table.timestamps()
    })
    await t.schema.create('binding_ulid_tickets', (table) => {
      table.ulid('id').primary()
      table.string('subject')
      table.timestamps()
    })
    await t.schema.create('binding_uuid_notifications', (table) => {
      table.uuid('id').primary()
      table.string('type')
      table.morphs('notifiable')
      table.text('data')
      table.timestamp('read_at').nullable()
      table.timestamps()
    })
    const registry = new ModelRegistry()
    registry.register(Invoice)
    registry.register(Ticket)
    resolver = new RouteModelResolverImpl(registry)
  })
  afterAll(async () => {
    for (const table of ['binding_uuid_invoices', 'binding_ulid_tickets', 'binding_uuid_notifications']) await t.schema.dropIfExists(table)
    await t.close()
  })
  beforeEach(async () => {
    for (const table of ['binding_uuid_invoices', 'binding_ulid_tickets', 'binding_uuid_notifications']) await t.db.table(table).truncate()
    invoice = await Invoice.create({ number: 'INV-1' })
    ticket = await Ticket.create({ subject: 'Help' })
    t.queries()
  })

  test.each(MALFORMED)('route model binding: {invoice} = %j', async (value) => {
    await expect(resolver.resolve('invoice', value)).rejects.toBeInstanceOf(ModelNotFoundError)
    await expect(resolver.resolve('ticket', value)).rejects.toBeInstanceOf(ModelNotFoundError)
    expect(t.queries()).toEqual([])
  })

  test('a well-formed id still binds, and a missing one is a 404 after the query', async () => {
    expect(((await resolver.resolve('invoice', invoice.getKey() as string)) as Invoice).getAttribute('number')).toBe('INV-1')
    expect(((await resolver.resolve('ticket', ticket.getKey() as string)) as Ticket).getAttribute('subject')).toBe('Help')
    await expect(resolver.resolve('invoice', '0199d0a8-6f6b-7c4e-9a52-3e1f7d9c2b10')).rejects.toBeInstanceOf(ModelNotFoundError)
    await expect(resolver.resolve('ticket', ticket.getKey() as string)).resolves.toBeInstanceOf(Ticket)
    expect(t.queries()).toHaveLength(4)
  })

  test('find() and findOrFail() of a malformed id find nothing without a query', async () => {
    expect(await Invoice.query().find('not-a-uuid')).toBeUndefined()
    await expect(Invoice.query().findOrFail('not-a-uuid')).rejects.toBeInstanceOf(ModelNotFoundError)
    await expect(Ticket.query().findOrFail('not-a-ulid')).rejects.toBeInstanceOf(ModelNotFoundError)
    expect((await Invoice.query().findMany(['not-a-uuid', '42'])).count()).toBe(0)
    expect(t.queries()).toEqual([])
  })

  test('findMany() and findOrFail([...]) skip the malformed ids and query the rest', async () => {
    expect((await Invoice.query().findMany(['not-a-uuid', invoice.getKey()])).count()).toBe(1)
    await expect(Invoice.query().findOrFail(['not-a-uuid', invoice.getKey()])).rejects.toBeInstanceOf(ModelNotFoundError)
    expect(t.queries()).toHaveLength(2)
  })

  test("a database notification (the user's notifications().findOrFail(id)) is a 404 for a malformed id", async () => {
    const id = '0199d0a8-6f6b-7c4e-9a52-3e1f7d9c2b10'
    await BindingNotification.query().insert({ id, type: 'Welcome', notifiable_type: 'User', notifiable_id: 1, data: '{}', read_at: null })
    t.queries()
    await expect(BindingNotification.query().findOrFail('not-a-uuid')).rejects.toBeInstanceOf(ModelNotFoundError)
    expect(t.queries()).toEqual([])
    expect((await BindingNotification.query().findOrFail(id)).type).toBe('Welcome')
    await expect(resolver.resolveExplicit(BindingNotification, 'not-a-uuid')).rejects.toBeInstanceOf(ModelNotFoundError)
  })
})
