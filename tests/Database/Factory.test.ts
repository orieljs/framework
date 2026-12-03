import { join } from 'node:path'
import { Collection } from '@orieljs/collections'
import { DatabaseError, discoverFactories, EloquentCollection, Factory, fake, Faker, FakerOverflowError, LogicError, Model } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, expectTypeOf, test } from 'vitest'
import { Post } from './fixtures/app/app/Models/Post'
import { Role } from './fixtures/app/app/Models/Role'
import { User } from './fixtures/app/app/Models/User'
import { PostFactory } from './fixtures/app/database/factories/PostFactory'
import RoleFactory from './fixtures/app/database/factories/RoleFactory'
import UserFactory from './fixtures/app/database/factories/UserFactory'
import { useDatabase, type TestDatabase } from './support/models'

describe('fake()', () => {
  test('is seedable, so data can be repeated', () => {
    const a = new Faker().seed(42)
    const b = new Faker().seed(42)
    expect([a.name(), a.safeEmail(), a.numberBetween(1, 100), a.sentence()]).toEqual([b.name(), b.safeEmail(), b.numberBetween(1, 100), b.sentence()])
    expect(fake()).toBe(fake())
  })

  test('formats', () => {
    const faker = new Faker().seed(7)
    expect(faker.safeEmail()).toMatch(/^[a-z]+\.[a-z]+\d+@example\.(com|org|net)$/)
    expect(faker.numerify('###-##')).toMatch(/^\d{3}-\d{2}$/)
    expect(faker.lexify('??')).toMatch(/^[a-z]{2}$/)
    expect(faker.sentence(4)).toMatch(/^[A-Z][a-z]*( [a-z]+){3}\.$/)
    expect(faker.uuid()).toMatch(/^[0-9a-f-]{36}$/)
    expect(faker.hexColor()).toMatch(/^#[0-9a-f]{6}$/)
    const date = faker.dateTimeBetween('-1 week', 'now')
    expect(date.getTime()).toBeGreaterThan(Date.now() - 8 * 86_400_000)
    expect(new Set(faker.randomElements([1, 2, 3, 4], 3)).size).toBe(3)
    expect(faker.text(50).length).toBeLessThanOrEqual(50)
  })

  test('unique() never repeats a value and gives up when it runs out', () => {
    const faker = new Faker().seed(1)
    const values = [faker.unique().randomElement([1, 2]), faker.unique().randomElement([1, 2])]
    expect(values.sort()).toEqual([1, 2])
    expect(() => faker.unique().randomElement([1, 2])).toThrow(FakerOverflowError)
    expect(() => faker.unique().randomElement([1, 2])).toThrow(DatabaseError)
    expect(() => faker.unique().randomElement([1, 2])).toThrow('Maximum retries of 10000 reached without finding a unique value')
    expect(faker.unique(true).randomElement([1, 2])).toBeTypeOf('number')
  })
})

class AppImage extends Model {
  declare imageable_type: string
  declare imageable_id: number
  protected override table = 'app_images'
  imageable() {
    return this.morphTo('imageable')
  }
}
class AppImageFactory extends Factory<AppImage> {
  model = AppImage
  definition() {
    return { url: 'a.png' }
  }
}
/** An override written before the third argument existed, as apps' copies of the old UserFactory are. */
class OldStylePostFactory extends PostFactory {
  protected override async attributesFor(overrides: Record<string, unknown>, index: number): Promise<Record<string, unknown>> {
    return super.attributesFor(overrides, index)
  }
}

describe('factories', () => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
    await t.schema.create('app_users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.boolean('is_admin').default(false)
      table.timestamps()
    })
    await t.schema.create('app_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('app_users')
      table.string('title')
      table.string('slug')
      table.timestamps()
      table.softDeletes()
    })
    await t.schema.create('app_roles', (table) => {
      table.id()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('app_role_user', (table) => {
      table.unsignedBigInteger('role_id')
      table.unsignedBigInteger('user_id')
    })
    await t.schema.create('app_images', (table) => {
      table.id()
      table.morphs('imageable')
      table.string('url')
      table.timestamps()
    })
  })
  afterAll(() => t.close())
  beforeEach(async () => {
    for (const table of ['app_images', 'app_role_user', 'app_posts', 'app_roles', 'app_users']) await t.db.table(table).delete()
  })

  test('Model.factory() needs a registered factory; discoverFactories() registers database/factories', async () => {
    expect(() => Role.factory()).toThrow(LogicError)
    expect(() => Role.factory()).toThrow('No factory registered for [Role].')
    await discoverFactories(join(import.meta.dirname, 'fixtures/app/database/factories'))
    expect(Role.factory()).toBeInstanceOf(RoleFactory)
  })

  test('make() builds unsaved models; create() saves them; count() returns a Collection', async () => {
    const made = await User.factory().make()
    expect(made).toBeInstanceOf(User)
    expect(made.exists).toBe(false)
    expect(made.email).toMatch(/@example\./)
    const created = await User.factory().create({ name: 'Taylor' })
    expect(created.exists).toBe(true)
    expect((await User.find(created.id))?.name).toBe('Taylor')
    const many = await User.factory(3).create()
    expect(many).toBeInstanceOf(Collection)
    expect(new Set(many.all().map((user) => user.email)).size).toBe(3)
    expect(await User.count()).toBe(4)
    expectTypeOf(created).toEqualTypeOf<User>()
    expectTypeOf(many).toEqualTypeOf<EloquentCollection<User>>()
    expectTypeOf(await UserFactory.new().count(2).admin().make()).toEqualTypeOf<EloquentCollection<User>>()
  })

  test("create() and make() with a count, and createMany(), return the model's Eloquent collection", async () => {
    const users = await UserFactory.new().count(3).create()
    expect(users).toBeInstanceOf(EloquentCollection)
    expect(users.modelKeys()).toHaveLength(3)
    await users.load('posts')
    expect(await users.toQuery().count()).toBe(3)
    expect(await UserFactory.new().count(2).make()).toBeInstanceOf(EloquentCollection)
    expect(await UserFactory.new().createMany(2)).toBeInstanceOf(EloquentCollection)
    expect(await User.factory().createMany([{ name: 'X' }])).toBeInstanceOf(EloquentCollection)
  })

  test("a model's own newCollection() class is used", async () => {
    class BadgeCollection<M extends Model = Model> extends EloquentCollection<M> {}
    class Badge extends Model {
      override newCollection<T extends Model>(this: T, models: T[] = []): EloquentCollection<T> {
        return new BadgeCollection(models)
      }
    }
    class BadgeFactory extends Factory<Badge> {
      model = Badge
      definition() {
        return { name: 'Gold' }
      }
    }
    expect(await BadgeFactory.new().count(2).make()).toBeInstanceOf(BadgeCollection)
  })

  test('raw(), state(), sequence() and custom state methods', async () => {
    expect(await UserFactory.new().raw({ name: 'Raw' })).toMatchObject({ name: 'Raw', is_admin: false })
    expect(await UserFactory.new().count(2).raw()).toHaveLength(2)
    const admin = await UserFactory.new().admin().create()
    expect((await admin.fresh())?.is_admin).toBe(true)
    const named = await User.factory().state((attributes) => ({ name: `${String(attributes.email).split('@')[0]}!` })).make()
    expect(named.name).toMatch(/!$/)
    const alternating = await User.factory().count(3).sequence({ name: 'A' }, { name: 'B' }).make()
    expect(alternating.all().map((user) => user.name)).toEqual(['A', 'B', 'A'])
    const indexed = await User.factory().count(2).sequence((_attributes, { index }) => ({ name: `User ${index + 1}` })).make()
    expect(indexed.all().map((user) => user.name)).toEqual(['User 1', 'User 2'])
  })

  test('attribute values: factories are created for their key, functions get the attributes', async () => {
    const post = await PostFactory.new().create({ title: 'Hello World' })
    expect(post.slug).toBe('hello-world')
    expect(await User.whereKey(post.user_id).exists()).toBe(true)
  })

  test('for() creates one parent for all children; has() creates children for each parent', async () => {
    const posts = await Post.factory().count(3).for(User.factory().state({ name: 'Author' })).create()
    expect(new Set(posts.all().map((post) => post.user_id)).size).toBe(1)
    expect((await User.find(posts.first()!.user_id))?.name).toBe('Author')

    const existing = await User.factory().create()
    const mine = await Post.factory().for(existing, 'author').create()
    expect(mine.user_id).toBe(existing.id)

    const users = await User.factory(2).has(Post.factory().count(2)).create()
    for (const user of users) expect(await user.posts().count()).toBe(2)
    const withRoles = await User.factory().has(Role.factory().count(2), 'roles').create()
    expect(await withRoles.roles().count()).toBe(2)
  })

  test('a stored .for() factory makes a parent for each create()', async () => {
    const posts = Post.factory().for(User.factory())
    const first = await posts.create()
    const second = await posts.create()
    expect(first.user_id).not.toBe(second.user_id)
    expect(new Set((await posts.count(2).create()).all().map((post) => post.user_id)).size).toBe(1)

    const existing = await User.factory().create()
    const hers = Post.factory().for(existing)
    expect([(await hers.create()).user_id, (await hers.create()).user_id]).toEqual([existing.id, existing.id])
  })

  test('afterMaking/afterCreating callbacks, createMany() and trashed()', async () => {
    const seen: string[] = []
    const factory = User.factory()
      .afterMaking((user) => void seen.push(`made ${user.name}`))
      .afterCreating((user) => void seen.push(`created ${user.name}`))
    await factory.create({ name: 'A' })
    await factory.make({ name: 'B' })
    expect(seen).toEqual(['made A', 'created A', 'made B'])
    expect((await User.factory().createMany([{ name: 'X' }, { name: 'Y' }])).count()).toBe(2)
    await Post.factory().trashed().create()
    expect(await Post.count()).toBe(0)
    expect(await Post.withTrashed().count()).toBe(1)
  })

  test('factories fill every attribute, guarded ones included (like Laravel\'s unguarded factories)', async () => {
    expect(Model.isUnguarded()).toBe(false)
    const admin = await User.factory().create({ is_admin: true })
    expect((await admin.fresh())?.is_admin).toBe(true)
  })

  test('a state or an attribute that sets the parent key wins over for(), whose factory then never runs', async () => {
    const author = await User.factory().create()
    const posts = Post.factory().for(User.factory())
    expect((await posts.create({ user_id: author.id })).user_id).toBe(author.id)
    expect((await posts.state({ user_id: author.id }).make()).user_id).toBe(author.id)
    expect(await User.count()).toBe(1)
    // guard: an attribute function still sees the parent's key
    const slugged = await Post.factory()
      .for(author)
      .state({ slug: (attributes: Record<string, unknown>) => `user-${String(attributes.user_id)}` })
      .create()
    expect(slugged.slug).toBe(`user-${author.id}`)
    expect((await posts.count(2).create()).all().map((post) => post.user_id)).not.toContain(author.id)
    expect(await User.count()).toBe(2)
  })

  test('createMany() shares one for() parent across its records, as count(n).create() does', async () => {
    const posts = await Post.factory().for(User.factory()).createMany(3)
    expect(new Set(posts.all().map((post) => post.user_id)).size).toBe(1)
    expect(await User.count()).toBe(1)
    await Post.factory().for(User.factory()).createMany([{ title: 'A' }, { title: 'B' }])
    expect(await User.count()).toBe(2)
  })

  test('for() on a morphTo sets the type without making the parent; an explicit id skips its factory', async () => {
    const images = await AppImageFactory.new().count(2).for(User.factory(), 'imageable').create()
    expect(images.all().map((image) => image.imageable_type)).toEqual(['User', 'User'])
    expect(new Set(images.all().map((image) => image.imageable_id)).size).toBe(1)
    expect(await User.count()).toBe(1)
    const owner = await User.factory().create()
    const mine = await AppImageFactory.new().for(User.factory(), 'imageable').create({ imageable_id: owner.id })
    expect([mine.imageable_type, mine.imageable_id]).toEqual(['User', owner.id])
    expect(await User.count()).toBe(2)
  })

  test('an attributesFor() override that drops the third argument still runs, one parent per model (guard)', async () => {
    const posts = await OldStylePostFactory.new().count(2).for(User.factory()).create()
    expect(new Set(posts.all().map((post) => post.user_id)).size).toBe(2)
  })
})
