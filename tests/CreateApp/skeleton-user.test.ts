import { Hasher } from '@orieljs/contracts'
import { Factory, Model } from '@orieljs/database'
import { HashManager } from '@orieljs/hashing'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { User } from '../../src/Oriel/CreateApp/templates/base/app/Models/User'
import UserFactory from '../../src/Oriel/CreateApp/templates/base/database/factories/UserFactory'
import { useDatabase, type TestDatabase } from '../Database/support/models'

let t: TestDatabase
const hasher = new HashManager(() => ({ driver: 'bcrypt', bcrypt: { rounds: 4 } }))
const passwords = async () => (await t.db.table('users').orderBy('id').get()).all().map((row) => String((row as { password: unknown }).password))

beforeAll(async () => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  await t.schema.create('users', (table) => {
    table.id()
    table.string('name')
    table.string('email').unique()
    table.timestamp('email_verified_at').nullable()
    table.string('password')
    table.rememberToken()
    table.timestamps()
    table.unsignedBigInteger('team_id').nullable()
  })
  await t.schema.create('teams', (table) => {
    table.id()
    table.string('name')
  })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.db.table('users').truncate()
  await t.db.table('teams').truncate()
  t.app.instance(Hasher, hasher)
})

test("the skeleton's User hashes a plain password when saved", async () => {
  await User.create({ name: 'Ann', email: 'ann@example.com', password: 'secret' })
  const [stored] = await passwords()
  expect(stored).not.toBe('secret')
  expect(await hasher.check('secret', stored!)).toBe(true)
})

test('a password hashed first, as the kits do, is kept', async () => {
  const hash = await hasher.make('secret')
  await User.create({ name: 'Bo', email: 'bo@example.com', password: hash })
  expect(await passwords()).toEqual([hash])
})

test("the factory's default password is hashed once and kept", async () => {
  await UserFactory.new().count(2).create()
  const [first, second] = await passwords()
  expect(first).toBe(second)
  expect(await hasher.check('password', first!)).toBe(true)
})

class Team extends Model {
  protected override table = 'teams'
  override timestamps = false
}
class TeamFactory extends Factory<Team> {
  model = Team
  definition() {
    return { name: 'Team' }
  }
}
class TeamMember extends User {
  protected override table = 'users'
  team() {
    return this.belongsTo(Team, 'team_id')
  }
}
class TeamMemberFactory extends UserFactory {
  override model = TeamMember
}

test("the factory's attributesFor() override keeps one for() parent for all the users it makes", async () => {
  await TeamMemberFactory.new().count(3).for(TeamFactory.new()).create()
  expect(await t.db.table('teams').count()).toBe(1)
  expect(new Set((await t.db.table('users').pluck('team_id')).all()).size).toBe(1)
})
