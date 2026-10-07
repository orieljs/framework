import { test } from 'vitest'
import { TestCase } from '../TestCase'

const t = TestCase.boot()

test('inspire prints a quote', async () => {
  await t.artisan('inspire').assertExitCode(0)
})

test('migrations run on a fresh in-memory database', async () => {
  await t.artisan('migrate').assertExitCode(0)
})
