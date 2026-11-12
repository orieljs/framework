import { S3Filesystem, type S3ClientLike } from '@orieljs/filesystem'
import { describe, expect, test, vi } from 'vitest'
import { vercelBlobClient } from '../../src/Oriel/Filesystem/vercelBlobClient'

vi.mock('@orieljs/support', async (original) => ({
  ...(await original<typeof import('@orieljs/support')>()),
  importOptional: vi.fn(async (packageName: string, neededFor: string) => {
    const { MissingPackageError } = await vi.importActual<typeof import('@orieljs/support')>('@orieljs/support')
    throw new MissingPackageError(packageName, neededFor, `npm install ${packageName}`)
  }),
}))

const client: S3ClientLike = { send: async () => ({}) }

describe('a disk without its SDK', () => {
  test('an s3 disk without the SDK says to install @aws-sdk/client-s3', async () => {
    const disk = new S3Filesystem(client, { bucket: 'b' })

    await expect(disk.put('a.txt', 'x')).rejects.toMatchObject({ name: 'MissingPackageError', packageName: '@aws-sdk/client-s3', neededFor: 'The s3 disk' })
  })

  test('an s3 disk built from a factory only calls it when used', async () => {
    const factory = vi.fn(async () => client)

    const disk = new S3Filesystem(factory, { bucket: 'b' })

    expect(factory).not.toHaveBeenCalled()
    expect(disk.url('a.txt')).toContain('a.txt')
    expect(factory).not.toHaveBeenCalled()
  })

  test('a blob disk without @vercel/blob says to install it', async () => {
    await expect(vercelBlobClient('token').head('a.txt')).rejects.toMatchObject({ name: 'MissingPackageError', packageName: '@vercel/blob', neededFor: 'The blob disk' })
  })
})
