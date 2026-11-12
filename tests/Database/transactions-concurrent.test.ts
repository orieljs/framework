import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

describeEachDriver('concurrent inner transactions', (driver, config) => {
  let t: TestDatabase
  const db = () => t.db.connection()
  const names = async () => (await db().table<{ name: string }>('tx_items').orderBy('name').pluck('name')).all()

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('tx_items')
    await t.schema.create('tx_items', (table) => {
      table.id()
      table.string('name')
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('tx_items')
    await t.close()
  })
  beforeEach(async () => {
    await db().table('tx_items').delete()
  })

  /**
   * Two inner transactions started at once, as Promise.all(items.map(…)) does: A inserts and fails a moment later,
   * long enough for B to insert and commit if they ran side by side.
   */
  async function race(): Promise<void> {
    const a = db().transaction(async (trx) => {
      await trx.table('tx_items').insert({ name: 'a' })
      await new Promise((resolve) => setTimeout(resolve, 30))
      throw new Error('a failed')
    })
    const b = db().transaction(async (trx) => {
      await trx.table('tx_items').insert({ name: 'b' })
    })
    await Promise.allSettled([a, b])
  }

  test('concurrent inner transactions roll back only their own work', async () => {
    await db().transaction(async (trx) => {
      await trx.table('tx_items').insert({ name: 'outer' })
      await race()
    })
    expect(await names()).toEqual(['b', 'outer'])
  })

  test('three deep, with the concurrency at the middle level', async () => {
    await db().transaction(async (trx) => {
      await trx.table('tx_items').insert({ name: 'outer' })
      await db().transaction(async (middle) => {
        await middle.table('tx_items').insert({ name: 'middle' })
        await race()
      })
    })
    expect(await names()).toEqual(['b', 'middle', 'outer'])
  })
})
