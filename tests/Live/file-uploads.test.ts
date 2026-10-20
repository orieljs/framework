import { ConfigRepository, type Application } from '@orieljs/framework/contracts'
import { Live, TemporaryUploadedFile } from '@orieljs/live'
import { FakeFile, StorageFake, travelBack, travelTo } from '@orieljs/framework/testing'
import { afterEach, describe, expect, test } from 'vitest'
import { storeTemporaryFiles, temporaryFileReference, uploadedFileFrom } from '../../src/Oriel/Live/uploads'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'
import { NoUploads, ProfilePhoto } from './support/uploads'

/** The upload route's throttle counts in the array cache here (an app's default store is its database). */
class UploadTest extends LiveTest {
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    app.make(ConfigRepository).set('cache.default', 'array')
  }
}

const t = UploadTest.boot()
afterEach(() => travelBack())

/** Stores `files` as the upload route does and returns their signed references. */
async function references(...files: File[]): Promise<string[]> {
  const stored = await storeTemporaryFiles(await Promise.all(files.map(uploadedFileFrom)))
  return stored.map(temporaryFileReference)
}

describe('the upload calls', () => {
  test('_startUpload answers a signed upload URL that lasts max_upload_time minutes, and renders nothing', async () => {
    StorageFake.fake('local')
    travelTo('2026-10-14T10:00:00Z')
    const form = await Live.test(ProfilePhoto)
    await form.call('_startUpload', 'photo', [{ name: 'me.png', size: 120, type: 'image/png' }], false)
    const url = form.effects().returns?.[0] as string
    expect(url).toMatch(/^\/oriel\/live\/upload-file\?expires=\d+&signature=[0-9a-f]+$/)
    expect(new URL(url, 'http://localhost').searchParams.get('expires')).toBe(String(Date.parse('2026-10-14T10:05:00Z') / 1000))
    expect(form.effects().html).toBeUndefined()
  })

  test('a component without WithFileUploads takes no upload', async () => {
    const plain = await Live.test(NoUploads)
    await expect(plain.call('_startUpload', 'photo', [], false)).rejects.toThrow(
      'Cannot handle file upload without [WithFileUploads] on the [no-uploads] component class.',
    )
    await expect(plain.call('_finishUpload', 'photo', [], false)).rejects.toThrow('without [WithFileUploads]')
  })

  test('_finishUpload puts the temporary file in the property, through the updating and updated hooks', async () => {
    StorageFake.fake('local')
    const form = await Live.test(ProfilePhoto)
    const [reference] = await references(FakeFile.image('me.png'))
    await form.call('_finishUpload', 'photo', [reference], false)
    const photo = form.get<TemporaryUploadedFile>('photo')
    expect(photo).toBeInstanceOf(TemporaryUploadedFile)
    expect(photo.clientName).toBe('me.png')
    expect(form.effects().returns).toEqual([[photo.filename]])
    form.assertHasNoErrors()
    expect(form.html()).toContain(`src="${photo.temporaryUrl().replaceAll('&', '&amp;')}"`)

    // updatedPhoto() validates at once: a text file is no image.
    await form.call('_finishUpload', 'photo', await references(FakeFile.create('notes.txt', 1)), false)
    form.assertHasErrors('photo').assertSeeText('The photo field must be an image.')
  })

  test('a multiple upload sets an array; a single upload into an array adds to it', async () => {
    StorageFake.fake('local')
    const form = await Live.test(ProfilePhoto)
    await form.call('_finishUpload', 'gallery', await references(FakeFile.image('a.png'), FakeFile.image('b.png')), true)
    expect(form.get<TemporaryUploadedFile[]>('gallery').map((file) => file.clientName)).toEqual(['a.png', 'b.png'])
    await form.call('_finishUpload', 'gallery', await references(FakeFile.image('c.png')), false)
    form.assertSeeText('a.png,b.png,c.png')
  })

  test('a reference the server did not sign, or a locked property, is refused', async () => {
    StorageFake.fake('local')
    const form = await Live.test(ProfilePhoto)
    await expect(form.call('_finishUpload', 'photo', ['forged.signature'], false)).rejects.toThrow('Live encountered corrupt data when trying to hydrate the [profile-photo] component.')
    await expect(form.call('_finishUpload', 'avatar', await references(FakeFile.image('a.png')), false)).rejects.toThrow('Cannot update property [avatar]')
  })

  test("_uploadErrored puts the upload route's errors on the property, or Livewire's message when there are none", async () => {
    const form = await Live.test(ProfilePhoto)
    const errors = JSON.stringify({ message: 'x', errors: { 'files.0': ['The files.0 field must not be greater than 12288 kilobytes.'] } })
    await form.call('_uploadErrored', 'photo', errors, false)
    expect(form.instance().errors.get('photo')).toEqual(['The photo field must not be greater than 12288 kilobytes.'])
    await form.call('_uploadErrored', 'gallery', JSON.stringify({ errors: { 'files.1': ['The files.1 field must be an image.'] } }), true)
    expect(form.instance().errors.get('gallery.1')).toEqual(['The gallery.1 field must be an image.'])
    await form.call('_uploadErrored', 'photo', null, false)
    expect(form.instance().errors.get('photo')).toEqual(['The photo failed to upload.'])
  })

  test('_removeUpload takes a file out of the property and deletes it from the temporary disk', async () => {
    const disk = StorageFake.fake('local')
    const form = await Live.test(ProfilePhoto)
    await form.call('_finishUpload', 'gallery', await references(FakeFile.image('a.png'), FakeFile.image('b.png')), true)
    const [a, b] = form.get<TemporaryUploadedFile[]>('gallery')
    await form.call('_removeUpload', 'gallery', a!.filename)
    expect(form.get<TemporaryUploadedFile[]>('gallery').map((file) => file.filename)).toEqual([b!.filename])
    expect(await disk.exists(`live-tmp/${a!.filename}`)).toBe(false)
    await form.call('_finishUpload', 'photo', await references(FakeFile.image('c.png')), false)
    await form.call('_removeUpload', 'photo', form.get<TemporaryUploadedFile>('photo').filename)
    form.assertSet('photo', null)
  })

  test('a finished upload removes the temporary files older than a day', async () => {
    const disk = StorageFake.fake('local')
    travelTo('2026-10-12T09:00:00Z')
    await references(FakeFile.image('old.png'))
    travelTo('2026-10-13T10:00:00Z')
    await references(FakeFile.image('recent.png'))
    travelTo('2026-10-14T09:30:00Z')
    const form = await Live.test(ProfilePhoto)
    await form.call('_finishUpload', 'photo', await references(FakeFile.image('new.png')), false)
    expect(await disk.files('live-tmp')).toHaveLength(2)
    t.app.make(ConfigRepository).set('live.temporary_file_upload.cleanup', false)
    travelTo('2026-10-16T09:30:00Z')
    await form.call('_finishUpload', 'photo', await references(FakeFile.image('newer.png')), false)
    expect(await disk.files('live-tmp')).toHaveLength(3)
  })

  test('the update endpoint takes the calls too, and the file stays in the signed snapshot between requests', async () => {
    StorageFake.fake('local')
    const page = await t.get('/uploads')
    const [reference] = await references(FakeFile.image('me.png'))
    const finished = await postUpdate(t, { snapshot: snapshotOf(page.content), calls: [{ method: '_finishUpload', params: ['photo', [reference], false] }] })
    finished.assertOk()
    const { snapshot } = (finished.json() as { components: Array<{ snapshot: string }> }).components[0]!
    const saved = await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })
    saved.assertOk()
    expect(JSON.parse((saved.json() as { components: Array<{ snapshot: string }> }).components[0]!.snapshot).data.stored[0][0]).toMatch(/^photos\/[A-Za-z0-9]{40}\.png$/)
  })
})

describe('Live.test()', () => {
  test('set() with a file uploads it as the browser would: the upload rules, the temporary disk, then the property', async () => {
    const disk = StorageFake.fake('local')
    const form = await Live.test(ProfilePhoto)
    await form.set('photo', FakeFile.image('me.png'))
    expect(form.get<TemporaryUploadedFile>('photo').clientName).toBe('me.png')
    await form.set('gallery', [FakeFile.image('a.png'), FakeFile.image('b.png')])
    form.assertSeeText('a.png,b.png')
    await form.call('save')
    form.assertHasNoErrors().assertSet('photo', null)
    expect(form.get<string[]>('stored')).toHaveLength(3)
    expect(await disk.files('photos')).toHaveLength(1)
    expect(await disk.files('gallery')).toHaveLength(2)
  })

  test('a file the upload rules refuse comes back as an error on the property', async () => {
    StorageFake.fake('local')
    t.app.make(ConfigRepository).set('live.temporary_file_upload.rules', ['required', 'file', 'max:1'])
    const form = await Live.test(ProfilePhoto)
    await form.set('photo', FakeFile.create('big.png', 2, 'image/png'))
    form.assertHasErrors('photo').assertSet('photo', null)
    expect(form.instance().errors.get('photo')).toEqual(['The photo field must not be greater than 1 kilobytes.'])
  })
})
