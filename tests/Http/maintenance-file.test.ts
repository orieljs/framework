import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { FileMaintenanceMode } from '@orieljs/http'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, writeFile: vi.fn(actual.writeFile), rename: vi.fn(actual.rename) }
})

const folders: string[] = []
const downPath = () => {
  const folder = mkdtempSync(join(tmpdir(), 'oriel-down-'))
  folders.push(folder)
  return join(folder, 'framework/down')
}

afterEach(() => {
  vi.mocked(writeFile).mockClear()
  vi.mocked(rename).mockClear()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

test('activate() writes a temporary file beside storage/framework/down, then renames it into place', async () => {
  const path = downPath()
  await new FileMaintenanceMode(path).activate({ status: 503, secret: 'let-me-in' })
  const [written] = vi.mocked(writeFile).mock.calls.map(([file]) => String(file))
  expect(written).not.toBe(path)
  expect(dirname(written!)).toBe(dirname(path))
  expect(vi.mocked(rename)).toHaveBeenCalledWith(written, path)
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ status: 503, secret: 'let-me-in' })
  expect(readdirSync(dirname(path))).toEqual(['down'])
})

test('a write that fails leaves neither a temporary file nor a down file', async () => {
  const path = downPath()
  vi.mocked(rename).mockRejectedValueOnce(new Error('disk full'))
  await expect(new FileMaintenanceMode(path).activate({ status: 503 })).rejects.toThrow('disk full')
  expect(readdirSync(dirname(path))).toEqual([])
})
