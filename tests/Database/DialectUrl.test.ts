import { DatabaseConfigError, mysqlPoolOptions } from '@orieljs/database'
import { describe, expect, test } from 'vitest'

describe('mysql connection url', () => {
  test('the url parts win over the individual keys, percent-decoded', () => {
    const options = mysqlPoolOptions({
      driver: 'mysql',
      url: 'mysql://oriel:s3cret%23pass@127.0.0.1:3307/oriel',
      host: 'db.internal',
      port: 3306,
      database: 'other',
      username: 'root',
      password: '',
    })
    expect(options).toMatchObject({ host: '127.0.0.1', port: 3307, user: 'oriel', password: 's3cret#pass', database: 'oriel' })
    expect(options).not.toHaveProperty('uri')
  })

  test('keys the url does not specify fall back to the config', () => {
    const options = mysqlPoolOptions({
      driver: 'mysql', url: 'mysql://127.0.0.1/app', port: 3310, username: 'root', password: 'secret', charset: 'latin1',
    })
    expect(options).toMatchObject({ host: '127.0.0.1', port: 3310, user: 'root', password: 'secret', database: 'app', charset: 'latin1' })
  })

  test('without a url the keys are used as they are', () => {
    expect(mysqlPoolOptions({ driver: 'mysql', host: 'h', port: '3306', database: 'd', username: 'u', password: 'p' }))
      .toMatchObject({ host: 'h', port: 3306, user: 'u', password: 'p', database: 'd', charset: 'utf8mb4' })
  })

  test('query parameters become options, JSON-parsed when possible, and win over the config', () => {
    const options = mysqlPoolOptions({
      driver: 'mysql',
      url: 'mysql://h/app?connectTimeout=5000&ssl=%7B%22rejectUnauthorized%22%3Afalse%7D&charset=latin1&timezone=%2B02%3A00',
      charset: 'utf8mb4',
    })
    expect(options).toMatchObject({ connectTimeout: 5000, ssl: { rejectUnauthorized: false }, charset: 'latin1', timezone: '+02:00' })
  })

  test('a malformed url throws a config error without leaking the password', () => {
    for (const url of ['not a url', 'mysql://u:s3cret%ZZ@h/app']) {
      try {
        mysqlPoolOptions({ driver: 'mysql', url })
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(DatabaseConfigError)
        expect((error as Error).message).toContain('Invalid database url')
        expect((error as Error).message).not.toContain('s3cret')
      }
    }
  })
})
