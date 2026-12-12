import { ConfigRepository, FilesystemManager, UrlGenerator, ValidationFactory, type Application } from '@orieljs/framework/contracts'
import { VercelBlobFilesystem } from '@orieljs/filesystem'
import { LiveError, TemporaryUploadedFile, UploadAlreadyStoredError } from '@orieljs/live'
import { FakeFile, StorageFake, travelBack, travelTo } from '@orieljs/framework/testing'
import { HttpResponse, IncomingRequest } from '@orieljs/framework'
import { afterEach, describe, expect, test } from 'vitest'
import { dehydrate, hydrate } from '../../src/Oriel/Live/synthesizers'
import { handlePreview, temporaryFileFromReference } from '../../src/Oriel/Live/uploads'
import { FakeBlobClient } from '../Filesystem/support/FakeBlobClient'
import { LiveTest } from './support/LiveTest'

/** The upload route's throttle counts in the array cache here (an app's default store is its database). */
class UploadTest extends LiveTest {
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    app.make(ConfigRepository).set('cache.default', 'array')
  }
}

const t = UploadTest.boot()
afterEach(() => travelBack())

/** A signed upload URL, as _startUpload hands it to the browser. */
const uploadUrl = (seconds = 300) => t.app.make(UrlGenerator).temporarySignedRoute('live.upload-file', seconds, undefined, false)

/** Uploads `files` to the signed URL the way the client does, and returns the references it answers. */
async function upload(...files: File[]): Promise<string[]> {
  const response = await t.post(uploadUrl(), { files }, { Accept: 'application/json' })
  response.assertOk()
  return (response.json() as { paths: string[] }).paths
}

describe('the upload endpoint', () => {
  test('stores each file in the temporary directory under a random name and answers a signed reference to it', async () => {
    const disk = StorageFake.fake('local')
    const [photo, notes] = await upload(FakeFile.image('photo.png', 4, 3), FakeFile.create('notes.txt', 1))
    const stored = await disk.files('live-tmp')
    expect(stored).toHaveLength(2)
    expect(stored.every((path) => /^live-tmp\/[A-Za-z0-9]{40}\.(png|txt)$/.test(path))).toBe(true)
    const file = temporaryFileFromReference(photo!)
    expect(file).toBeInstanceOf(TemporaryUploadedFile)
    expect([file.clientName, file.mimeType, file.extension(), file.size]).toEqual(['photo.png', 'image/png', 'png', FakeFile.image('photo.png', 4, 3).size])
    expect(stored).toContain(`live-tmp/${file.filename}`)
    expect(temporaryFileFromReference(notes!).clientName).toBe('notes.txt')
  })

  test('refuses a URL without a valid signature (401) and stores nothing', async () => {
    const disk = StorageFake.fake('local')
    ;(await t.post('/oriel/live/upload-file', { files: [FakeFile.image('a.png')] }, { Accept: 'application/json' })).assertStatus(401)
    const url = uploadUrl(300)
    travelTo(Date.now() + 301_000)
    ;(await t.post(url, { files: [FakeFile.image('a.png')] }, { Accept: 'application/json' })).assertStatus(401)
    expect(await disk.files('live-tmp')).toEqual([])
  })

  test('checks every file against the upload rules: 12 MB by default, live.temporary_file_upload.rules when set', async () => {
    const disk = StorageFake.fake('local')
    // Over http.max_body_size (8 MB by default) the kernel answers 413 before any rule runs: raise it for 12 MB uploads.
    t.app.make(ConfigRepository).set('http.max_body_size', 16 * 1024 * 1024)
    const big = await t.post(uploadUrl(), { files: [FakeFile.create('big.pdf', 12_289)] }, { Accept: 'application/json' })
    big.assertStatus(422)
    expect((big.json() as { errors: Record<string, string[]> }).errors).toEqual({ 'files.0': ['The files.0 field must not be greater than 12288 kilobytes.'] })
    t.app.make(ConfigRepository).set('live.temporary_file_upload.rules', 'required|image')
    const text = await t.post(uploadUrl(), { files: [FakeFile.image('a.png'), FakeFile.create('b.txt', 1)] }, { Accept: 'application/json' })
    text.assertStatus(422)
    expect(Object.keys((text.json() as { errors: Record<string, string[]> }).errors)).toEqual(['files.1'])
    expect(await disk.files('live-tmp')).toEqual([])
  })

  test('a reference the server did not sign is refused', async () => {
    StorageFake.fake('local')
    const [reference] = await upload(FakeFile.image('photo.png'))
    const [payload, signature] = reference!.split('.') as [string, string]
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), filename: '../../.env' })).toString('base64url')
    expect(() => temporaryFileFromReference(`${forged}.${signature}`)).toThrow('Live encountered corrupt data')
    expect(() => temporaryFileFromReference('nonsense')).toThrow('Live encountered corrupt data')
  })
})

describe('a temporary file', () => {
  test('reads its bytes from the temporary disk and stores itself, by default on that disk', async () => {
    const disk = StorageFake.fake('local')
    const image = FakeFile.image('photo.png')
    const file = temporaryFileFromReference((await upload(image))[0]!)
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(new Uint8Array(await image.arrayBuffer()))
    const stored = await file.store('avatars')
    expect(stored).toMatch(/^avatars\/[A-Za-z0-9]{40}\.png$/)
    expect(await disk.exists(stored)).toBe(true)
    expect(new Uint8Array(await disk.getBytes(stored))).toEqual(new Uint8Array(await image.arrayBuffer()))
  })

  test('delete() removes the temporary file', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    expect(await file.exists()).toBe(true)

    await file.delete()

    expect(await file.exists()).toBe(false)
  })

  test('store() moves the upload, leaving no temporary file', async () => {
    const disk = StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)

    const stored = await file.store('avatars')

    expect(await file.exists()).toBe(false)
    expect(await disk.files('live-tmp')).toEqual([])
    expect(await disk.exists(stored)).toBe(true)
  })

  test('store() on another disk copies it there and deletes the temporary file', async () => {
    const temporary = StorageFake.fake('local')
    const other = StorageFake.fake('s3')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)

    const stored = await file.store('avatars', 's3')

    expect(stored).toMatch(/^avatars\/[A-Za-z0-9]{40}\.png$/)
    expect(await other.exists(stored)).toBe(true)
    expect(await temporary.files('live-tmp')).toEqual([])
  })

  test('storeAs() moves it under the given name', async () => {
    const disk = StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)

    expect(await file.storeAs('avatars', 'me.png')).toBe('avatars/me.png')

    expect(await disk.exists('avatars/me.png')).toBe(true)
    expect(await file.exists()).toBe(false)
  })

  test('a second store() throws UploadAlreadyStoredError naming the stored path', async () => {
    const disk = StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    await file.storeAs('avatars', 'me.png')

    const again = file.store('elsewhere')

    await expect(again).rejects.toBeInstanceOf(UploadAlreadyStoredError)
    await expect(again).rejects.toThrow('This upload was stored already, at avatars/me.png. Reset the property after storing it.')
    await expect(file.storeAs('elsewhere', 'me.png')).rejects.toBeInstanceOf(UploadAlreadyStoredError)
    expect(await disk.files('elsewhere')).toEqual([])
  })

  test('temporaryUrl() after store() throws UploadAlreadyStoredError', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    await file.storeAs('avatars', 'me.png')

    expect(() => file.temporaryUrl()).toThrow(UploadAlreadyStoredError)
  })

  test('on a Blob disk, store() leaves nothing under live-tmp', async () => {
    const client = new FakeBlobClient()
    const blob = new VercelBlobFilesystem(client, { token: 'vercel_blob_rw_AbC123_secret' })
    t.app.make(FilesystemManager).extend('fake-blob', () => blob)
    const config = t.app.make(ConfigRepository)
    config.set('filesystems.disks.news', { driver: 'fake-blob' })
    config.set('live.temporary_file_upload.disk', 'news')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    expect(await blob.files('live-tmp')).toHaveLength(1)

    const stored = await file.store('covers')

    expect(await blob.files('live-tmp')).toEqual([])
    expect(await blob.exists(stored)).toBe(true)
  })

  test("reads as text or a stream, and hashName() is a random name with the upload's extension", async () => {
    StorageFake.fake('local')
    const notes = new File(['dear diary'], 'notes.txt', { type: 'text/plain' })
    const file = temporaryFileFromReference((await upload(notes))[0]!)
    expect(await file.text()).toBe('dear diary')
    expect(await new Response(file.stream()).text()).toBe('dear diary')
    expect(file.hashName()).toMatch(/^[A-Za-z0-9]{40}\.txt$/)
    expect(file.hashName()).not.toBe(file.hashName())
    expect(file.clientExtension()).toBe('txt')
  })

  test('passes the file rules, which read its bytes', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png', 20, 10)))[0]!)
    const validator = t.app.make(ValidationFactory).make({ photo: file }, { photo: 'required|image|mimes:png|max:1024|dimensions:min_width=20' })
    expect(await validator.passes()).toBe(true)
    expect(await t.app.make(ValidationFactory).make({ photo: file }, { photo: 'mimes:pdf' }).passes()).toBe(false)
  })

  test('travels in a snapshot as its signed data, and comes back as a temporary file', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    const registry = t.app.make((await import('@orieljs/framework/contracts')).ClassRegistry)
    const dehydrated = dehydrate([file], registry, 'form.photos')
    expect(dehydrated).toEqual([[[{ filename: file.filename, name: 'photo.png', size: file.size, type: 'image/png', extension: 'png' }, { s: 'fil' }]], { s: 'arr' }])
    const [back] = (await hydrate(JSON.parse(JSON.stringify(dehydrated)), registry)) as TemporaryUploadedFile[]
    expect(back).toBeInstanceOf(TemporaryUploadedFile)
    expect(back!.filename).toBe(file.filename)
  })
})

describe('previews', () => {
  test('temporaryUrl() is a signed link the preview route serves the file to, as a sandboxed attachment', async () => {
    StorageFake.fake('local')
    const image = FakeFile.image('photo.png')
    const file = temporaryFileFromReference((await upload(image))[0]!)
    expect(file.isPreviewable()).toBe(true)
    const url = file.temporaryUrl()
    expect(url).toMatch(new RegExp(`^/oriel/live/preview-file/${file.filename}\\?expires=\\d+&signature=[0-9a-f]+$`))
    const response = await t.get(url)
    response.assertOk().assertHeader('Content-Type', 'image/png').assertHeader('X-Content-Type-Options', 'nosniff')
    expect(response.headers.get('Content-Security-Policy')).toBe("sandbox; default-src 'none'")
    expect(response.headers.get('Content-Disposition')).toBe(`attachment; filename="${file.filename}"`)
    expect(new Uint8Array(await new Response(response.content).arrayBuffer()).length).toBeGreaterThan(0)
  })

  test('the preview is an HttpResponse with the bytes', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    const request = new IncomingRequest(new Request(new URL(file.temporaryUrl(), 'http://localhost')))
    const response = await handlePreview(request, file.filename)
    expect(response).toBeInstanceOf(HttpResponse)
    expect((response as HttpResponse).content).toBeInstanceOf(Uint8Array)
    expect(response.headers.get('content-type')).toBe('image/png')
  })

  test('a link stays the same within the hour, so a re-render does not reload the image', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    travelTo('2026-10-14T10:05:00Z')
    const first = file.temporaryUrl()
    travelTo('2026-10-14T10:29:00Z')
    expect(file.temporaryUrl()).toBe(first)
    expect(new URL(first, 'http://localhost').searchParams.get('expires')).toBe(String(Date.parse('2026-10-14T10:59:59Z') / 1000))
    travelTo('2026-10-14T10:31:00Z')
    expect(new URL(file.temporaryUrl(), 'http://localhost').searchParams.get('expires')).toBe(String(Date.parse('2026-10-14T11:59:59Z') / 1000))
  })

  test('an unsigned or expired link is refused (401); a file that is gone is a 404', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.image('photo.png')))[0]!)
    ;(await t.get(`/oriel/live/preview-file/${file.filename}`)).assertStatus(401)
    const url = file.temporaryUrl()
    await file.delete()
    ;(await t.get(url)).assertStatus(404)
    travelTo(Date.now() + 3 * 3600_000)
    ;(await t.get(url)).assertStatus(401)
  })

  test('a file whose type is not in live.temporary_file_upload.preview_mimes has no temporary URL', async () => {
    StorageFake.fake('local')
    const file = temporaryFileFromReference((await upload(FakeFile.create('report.pdf', 1)))[0]!)
    expect(file.isPreviewable()).toBe(false)
    expect(() => file.temporaryUrl()).toThrow(LiveError)
    expect(() => file.temporaryUrl()).toThrow('File with extension "pdf" is not previewable. See the live.temporary_file_upload.preview_mimes config.')
  })
})
