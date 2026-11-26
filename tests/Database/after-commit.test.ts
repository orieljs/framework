import { DatabaseManagerImpl } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

describeEachDriver('afterCommit()', (driver, config) => {
  let t: TestDatabase
  const db = () => t.db.connection()
  const log: string[] = []
  const count = async () => Number(await db().table('ac_items').count())

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('ac_items')
    await t.schema.create('ac_items', (table) => {
      table.id()
      table.string('name')
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('ac_items')
    await t.close()
  })
  beforeEach(async () => {
    log.length = 0
    await db().table('ac_items').delete()
  })

  test('a callback waits for the outermost commit', async () => {
    await db().transaction(async () => {
      await db().afterCommit(() => log.push('outer'))
      await db().transaction(async () => {
        await db().afterCommit(() => log.push('middle'))
        await db().transaction(async () => {
          await db().afterCommit(() => log.push('inner'))
        })
        log.push('inner levels committed')
      })
      log.push('before the commit')
    })
    expect(log).toEqual(['inner levels committed', 'before the commit', 'outer', 'middle', 'inner'])
  })

  test('a rollback drops it', async () => {
    await expect(
      db().transaction(async () => {
        await db().afterCommit(() => log.push('never'))
        throw new Error('rolled back')
      }),
    ).rejects.toThrow('rolled back')
    expect(log).toEqual([])
  })

  test("an inner rollback drops only its level's", async () => {
    await db().transaction(async () => {
      await db().afterCommit(() => log.push('outer'))
      await db()
        .transaction(async () => {
          await db().afterCommit(() => log.push('inner'))
          throw new Error('inner failed')
        })
        .catch(() => undefined)
    })
    expect(log).toEqual(['outer'])
  })

  test('outside a transaction it runs at once', async () => {
    await db().afterCommit(() => log.push('now'))
    await t.db.afterCommit(() => log.push('through the manager'))
    expect(log).toEqual(['now', 'through the manager'])
  })

  test('the manager waits for the default connection’s transaction', async () => {
    await t.db.transaction(async () => {
      await t.db.afterCommit(() => log.push('after'))
      log.push('inside')
    })
    expect(log).toEqual(['inside', 'after'])
  })

  test('concurrent transactions keep their own', async () => {
    const failing = db().transaction(async () => {
      await db().afterCommit(() => log.push('a'))
      await new Promise((resolve) => setTimeout(resolve, 20))
      throw new Error('a failed')
    })
    const passing = db().transaction(async () => {
      await db().afterCommit(() => log.push('b'))
    })
    await Promise.allSettled([failing, passing])
    expect(log).toEqual(['b'])
  })

  test('a beginTransaction() level holds them until commit(), and drops them on rollBack()', async () => {
    await db().beginTransaction()
    await db().afterCommit(() => log.push('committed'))
    expect(log).toEqual([])
    await db().commit()
    expect(log).toEqual(['committed'])

    await db().beginTransaction()
    await db().afterCommit(
      () => log.push('never'),
      () => log.push('rolled back'),
    )
    await db().rollBack()
    expect(log).toEqual(['committed', 'rolled back'])
  })

  test("the testing traits' transaction holds none: a test's own transaction(fn) runs them at its commit", async () => {
    await db().beginTransaction()
    db().ignoreAfterCommitAtCurrentLevel()
    try {
      await db().afterCommit(() => log.push('at once'))
      expect(log).toEqual(['at once'])
      await db().transaction(async () => {
        await db().afterCommit(() => log.push('when the test’s transaction commits'))
      })
      await db().beginTransaction()
      await db().afterCommit(() => log.push('when the test’s beginTransaction() commits'))
      expect(log).toEqual(['at once', 'when the test’s transaction commits'])
      await db().commit()
      expect(log).toEqual(['at once', 'when the test’s transaction commits', 'when the test’s beginTransaction() commits'])
    } finally {
      await db().rollBack()
    }
  })

  test('a callback that queries runs on the connection', async () => {
    let seen = -1
    await db().transaction(async (trx) => {
      await trx.table('ac_items').insert({ name: 'committed' })
      await db().afterCommit(async () => {
        seen = await count()
        await db().table('ac_items').insert({ name: 'afterwards' })
      })
    })
    expect(seen).toBe(1)
    expect(await count()).toBe(2)
  })

  test('one that throws rejects transaction() after the commit', async () => {
    await expect(
      db().transaction(async (trx) => {
        await trx.table('ac_items').insert({ name: 'kept' })
        await db().afterCommit(() => {
          throw new Error('after the commit')
        })
      }),
    ).rejects.toThrow('after the commit')
    expect(await count()).toBe(1)
  })

  test('one added after its level ended runs if that level committed, and is dropped if it rolled back', async () => {
    // A dispatch nobody awaited reaches afterCommit() late, still in the transaction's async context.
    let release!: () => void
    let ended = new Promise<void>((resolve) => (release = resolve))
    let added!: Promise<void>
    await db().transaction(async () => {
      added = ended.then(() => db().afterCommit(() => log.push('after the commit')))
    })
    release()
    await added
    ended = new Promise<void>((resolve) => (release = resolve))
    await db()
      .transaction(async () => {
        added = ended.then(() => db().afterCommit(() => log.push('never')))
        throw new Error('rolled back')
      })
      .catch(() => undefined)
    release()
    await added
    await db().transaction(async () => {
      ended = new Promise<void>((resolve) => (release = resolve))
      await db().transaction(async () => {
        added = ended.then(() => db().afterCommit(() => log.push('with the outer')))
      })
      release()
      await added
      log.push('outer still open')
    })
    expect(log).toEqual(['after the commit', 'outer still open', 'with the outer'])
  })

  test("onRollBack runs when its level rolls back, a committed inner level's with the outer", async () => {
    await db()
      .transaction(async () => {
        await db().transaction(async () => {
          await db().afterCommit(
            () => log.push('inner commit'),
            () => log.push('inner rollback'),
          )
        })
        await db()
          .transaction(async () => {
            await db().afterCommit(
              () => log.push('second commit'),
              () => log.push('second rollback'),
            )
            throw new Error('second failed')
          })
          .catch(() => undefined)
        log.push('outer fails next')
        throw new Error('outer failed')
      })
      .catch(() => undefined)
    expect(log).toEqual(['second rollback', 'outer fails next', 'inner rollback'])
    log.length = 0
    await db().transaction(async () => {
      await db().afterCommit(
        () => log.push('committed'),
        () => log.push('not this'),
      )
    })
    expect(log).toEqual(['committed'])
  })
})

test('the manager runs one at once without opening a connection', async () => {
  const manager = new DatabaseManagerImpl({ default: 'missing', connections: {} })
  const log: string[] = []
  await manager.afterCommit(() => log.push('now'))
  expect(log).toEqual(['now'])
})
