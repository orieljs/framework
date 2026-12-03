import { join } from 'node:path'
import { EventDispatcher, Hasher } from '@orieljs/contracts'
import { LogicError, Model, ModelRegistry, TypeGenerator } from '@orieljs/database'
import { ArgonHasher, BcryptHasher, HashManager } from '@orieljs/hashing'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { FakeEvents } from './support/FakeEvents'
import { useDatabase, type TestDatabase } from './support/models'

class HashedUser extends Model {
  declare id: number
  declare name: string
  declare password: string
  declare recovery_code: string | null
  protected override table = 'hashed_users'
  protected override fillable = ['name', 'password', 'recovery_code']
  protected override hidden = ['password', 'recovery_code']
  protected override casts = { password: 'hashed', recovery_code: 'hashed' } as const
}

let t: TestDatabase
const hasher = new HashManager(() => ({ driver: 'bcrypt', bcrypt: { rounds: 4 } }))
const stored = async (id: number): Promise<Record<string, unknown>> => (await t.db.table('hashed_users').where('id', id).first())!

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('hashed_users', (table) => {
    table.id()
    table.string('name')
    table.string('password')
    table.string('recovery_code').nullable()
    table.timestamps()
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.db.table('hashed_users').truncate()
  t.app.instance(Hasher, hasher)
})

test('create() stores a hash of the plain value, which the hasher accepts', async () => {
  const user = await HashedUser.create({ name: 'Ann', password: 'secret' })
  const row = await stored(user.id)
  expect(row.password).toMatch(/^\$2y\$04\$/)
  expect(await hasher.check('secret', String(row.password))).toBe(true)
  expect(user.password).toBe(row.password)
  expect(user.isDirty()).toBe(false)
  expect(user.toArray()).not.toHaveProperty('password')
})

test('the value is hashed before the saving event, so every listener sees the hash', async () => {
  const events = new FakeEvents()
  t.app.instance(EventDispatcher, events)
  const seen: unknown[] = []
  HashedUser.saving((user) => {
    seen.push(user.password)
  })
  try {
    await HashedUser.create({ name: 'Ann', password: 'secret' })
    expect(seen).toHaveLength(1)
    expect(String(seen[0])).toMatch(/^\$2y\$04\$/)
  } finally {
    t.app.forgetInstance(EventDispatcher)
    Model.clearBootedModels()
  }
})

test('a value a creating listener assigns is hashed before the insert, and nothing is left to hash', async () => {
  t.app.instance(EventDispatcher, new FakeEvents())
  HashedUser.creating((user) => {
    user.password = 'generated'
  })
  try {
    const user = await HashedUser.create({ name: 'Ann' })
    const hash = String((await stored(user.id)).password)
    expect(hash).toMatch(/^\$2y\$04\$/)
    expect(await hasher.check('generated', hash)).toBe(true)
    expect(user.password).toBe(hash)
    await user.save()
    expect((await stored(user.id)).password).toBe(hash)
  } finally {
    t.app.forgetInstance(EventDispatcher)
    Model.clearBootedModels()
  }
})

test('a value a saving listener assigns on an update is hashed before the write, and nothing is left to hash', async () => {
  const user = await HashedUser.create({ name: 'Ann', password: 'secret' })
  t.app.instance(EventDispatcher, new FakeEvents())
  let rotate = true
  HashedUser.saving((model) => {
    if (!rotate) return
    rotate = false
    model.password = 'rotated'
  })
  try {
    user.name = 'Annie'
    await user.save()
    const hash = String((await stored(user.id)).password)
    expect(hash).toMatch(/^\$2y\$04\$/)
    expect(await hasher.check('rotated', hash)).toBe(true)
    expect(user.password).toBe(hash)
    await user.save()
    expect((await stored(user.id)).password).toBe(hash)
  } finally {
    t.app.forgetInstance(EventDispatcher)
    Model.clearBootedModels()
  }
})

test('until save() the attribute holds the value as given (the hasher is asynchronous)', () => {
  const user = HashedUser.make({ name: 'Ann', password: 'secret' })
  expect(user.password).toBe('secret')
})

test('only a newly assigned value is hashed: other saves keep the stored hash', async () => {
  const user = await HashedUser.create({ name: 'Ann', password: 'secret' })
  const first = (await stored(user.id)).password
  user.name = 'Annie'
  await user.save()
  expect((await stored(user.id)).password).toBe(first)
  const fresh = (await HashedUser.find(user.id))!
  fresh.name = 'Ann again'
  await fresh.save()
  expect((await stored(user.id)).password).toBe(first)
  fresh.password = 'changed'
  await fresh.save()
  const changed = String((await stored(user.id)).password)
  expect(changed).not.toBe(first)
  expect(await hasher.check('changed', changed)).toBe(true)
  await fresh.update({ password: 'again' })
  expect(await hasher.check('again', String((await stored(user.id)).password))).toBe(true)
})

test('a value that is already a hash of the configured kind is stored as it is', async () => {
  const hash = await hasher.make('secret')
  const user = await HashedUser.create({ name: 'Ann', password: hash })
  expect((await stored(user.id)).password).toBe(hash)
})

test("a hash made with another algorithm or cost is refused with Laravel's message, and nothing is written", async () => {
  const otherCost = await new BcryptHasher({ rounds: 5 }).make('secret')
  await expect(HashedUser.create({ name: 'Ann', password: otherCost })).rejects.toThrow("Could not verify the hashed value's configuration.")
  const argon = await new ArgonHasher({ memory: 1024, time: 1, threads: 1 }).make('secret')
  await expect(HashedUser.create({ name: 'Bob', password: argon })).rejects.toThrow(LogicError)
  expect(await t.db.table('hashed_users').count()).toBe(0)
})

test("a hash of a lower cost than configured is kept, as Laravel's", async () => {
  t.app.instance(Hasher, new HashManager(() => ({ driver: 'bcrypt', bcrypt: { rounds: 12 } })))
  const laravel = '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi'
  const user = await HashedUser.create({ name: 'Ann', password: laravel })
  expect((await stored(user.id)).password).toBe(laravel)
})

test('null stays null; numbers are hashed as their text', async () => {
  const user = await HashedUser.create({ name: 'Ann', password: 1234, recovery_code: null })
  const row = await stored(user.id)
  expect(row.recovery_code).toBeNull()
  expect(await hasher.check('1234', String(row.password))).toBe(true)
})

test('a value that is not a string or a number is refused, and nothing is written', async () => {
  await expect(HashedUser.create({ name: 'Ann', password: { secret: 1 } })).rejects.toThrow(
    new LogicError('The hashed cast on [password] needs a string, got object.'),
  )
  await expect(HashedUser.create({ name: 'Bob', password: ['a', 'b'] })).rejects.toThrow('The hashed cast on [password] needs a string, got array.')
  await expect(HashedUser.create({ name: 'Cat', password: true })).rejects.toThrow('The hashed cast on [password] needs a string, got boolean.')
  expect(await t.db.table('hashed_users').count()).toBe(0)
})

test('without a Hasher binding saving explains what is missing', async () => {
  t.app.forgetInstance(Hasher)
  await expect(HashedUser.create({ name: 'Ann', password: 'secret' })).rejects.toThrow(
    'The hashed cast needs a Hasher: register HashingServiceProvider (or bind the Hasher contract).',
  )
})

test('model:types types a hashed attribute as a string', async () => {
  const registry = new ModelRegistry()
  registry.register(HashedUser, join(import.meta.dirname, 'app/Models/HashedUser.ts'))
  const generated = await new TypeGenerator({ outputFile: join(import.meta.dirname, 'types/models.d.ts') }).generate(registry.all())
  expect(generated).toContain('      password: string\n')
  expect(generated).toContain('      recovery_code: string | null\n')
})
