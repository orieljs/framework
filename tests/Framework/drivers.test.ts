import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const manifest = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../src/Oriel/${name}/package.json`, import.meta.url), 'utf8')) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
    peerDependenciesMeta?: Record<string, { optional?: boolean }>
  }

const SQLITE = 'better-sqlite3'
const S3 = ['@aws-sdk/client-s3', '@aws-sdk/s3-request-presigner']
const BLOB = '@vercel/blob'

describe('drivers are optional peers, not dependencies', () => {
  test.each([
    ['Framework', [SQLITE, ...S3, BLOB]],
    ['Database', [SQLITE]],
    ['Filesystem', [...S3, BLOB]],
  ])('%s', (name, drivers) => {
    const pkg = manifest(name)
    for (const driver of drivers) {
      expect(pkg.dependencies ?? {}, driver).not.toHaveProperty([driver])
      expect(pkg.peerDependencies ?? {}, driver).toHaveProperty([driver])
      expect(pkg.peerDependenciesMeta?.[driver]?.optional, driver).toBe(true)
      expect(pkg.devDependencies ?? {}, driver).toHaveProperty([driver])
    }
  })

  test('the peer ranges are the ones the changelog promises', () => {
    expect(manifest('Framework').peerDependencies).toMatchObject({
      [SQLITE]: '^13.0.3',
      '@aws-sdk/client-s3': '^3.1139.0',
      '@aws-sdk/s3-request-presigner': '^3.1139.0',
      [BLOB]: '^2.8.2',
    })
  })
})
