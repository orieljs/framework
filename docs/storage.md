# File storage

Oriel's `Storage` reads and writes files on disks: folders on your server, or an Amazon S3 bucket (or any S3-compatible
service), through one API.

## Configuration

Your disks are in `config/filesystems.ts`. Each disk names its driver, `local`, `s3` or `vercel-blob`, and its
settings; `default` names the disk `Storage` uses when you don't name one (`FILESYSTEM_DISK`, else `local`). A new app
has four disks: `local`, `public`, `s3` and `blob`.

### The local driver

A `local` disk's paths are relative to its `root`, an absolute folder. The `local` disk's root is
`storage/app/private`:

```ts
import { Storage } from '@orieljs/framework'

await Storage.disk('local').put('example.txt', 'Contents')
```

A path that climbs out of the root with `../` throws. A new app's `local` disk has `serve: true`, so its files can be
shared through [temporary URLs](#temporary-urls), as in Laravel 11.

### The public disk

The `public` disk is for files anyone may download: its root is `storage/app/public`, its files are written public, and
its `url` is `APP_URL` with `/storage`. To serve those files, link `public/storage` to `storage/app/public`:

```sh
node oriel storage:link
```

It always makes that one link. `--relative` makes it relative, and `--force` makes it again. The `links` entry of a new
app's `config/filesystems.ts` isn't read yet.

### The S3 driver

The `s3` disk needs the AWS SDK, which you install yourself:

```sh
npm install @aws-sdk/client-s3 @aws-sdk/s3-request-presigner
```

It reads `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION`, `AWS_BUCKET`, `AWS_URL`,
`AWS_ENDPOINT` and `AWS_USE_PATH_STYLE_ENDPOINT` from your `.env`. For an S3-compatible service, such as MinIO or
Cloudflare R2, set `endpoint`, and `usePathStyleEndpoint` if it wants the bucket in the path.

### The Vercel Blob driver

On Vercel, files your app stores need a disk that outlives the function: the `blob` disk keeps them in a
[Vercel Blob](https://vercel.com/docs/vercel-blob) store. Create a store in your Vercel project's Storage tab and
connect it to the project: Vercel then sets `BLOB_READ_WRITE_TOKEN`, which the disk reads. The disk needs
`@vercel/blob` in your dependencies: `npm install @vercel/blob`.

> [!NOTE]
> `npm audit` reports an advisory in `zod`, which `@vercel/blob` brings in through Vercel's own packages (`@vercel/oidc`,
> then `@vercel/cli-config`). Until Vercel releases a fix there, an override in your `package.json` gives them the fixed
> version (`pnpm.overrides` for pnpm, `resolutions` for Yarn):
>
> ```json
> { "overrides": { "zod": "^4.6.6" } }
> ```

```ts
import { Storage } from '@orieljs/framework'
declare const cover: Uint8Array
// ---cut---
await Storage.disk('blob').put('covers/launch.png', cover)

const address = Storage.disk('blob').url('covers/launch.png')
```

`url()` gives the file's public address in the store, worked out from the token; set `BLOB_URL` to use another one
(a custom domain). `root` (`BLOB_ROOT`) keeps every path under a folder, so preview deployments can write under
`preview` and never touch production's files. Blob stores here are public: a `private` disk or file is refused, and
`temporaryUrl()` returns the public address. A Vercel function accepts request bodies up to 4.5 MB, which limits what
a form can upload through it.

## Obtaining disk instances

`Storage` works on the default disk; `Storage.disk(name)` on another:

```ts
import { Storage } from '@orieljs/framework'

await Storage.put('avatars/1.txt', 'Contents')
await Storage.disk('s3').put('avatars/1.txt', 'Contents')
```

## Retrieving files

Every method is async. `get()` gives a file's contents as a string, `getBytes()` as a `Uint8Array`, and `readStream()`
as a web `ReadableStream`. A missing file throws.

```ts
import { Storage } from '@orieljs/framework'

const contents = await Storage.get('file.txt')
const bytes = await Storage.getBytes('photo.jpg')
const stream = await Storage.readStream('video.mp4')

if (await Storage.exists('file.txt')) {
  // ...
}
```

`missing()` is `exists()`'s opposite.

### File URLs

`url()` gives a file's public URL: the disk's `url` with the path. A `local` disk with no `url`, such as `local`,
throws.

```ts
import { Storage } from '@orieljs/framework'

const url = Storage.disk('public').url('avatars/1.jpg')
```

On an S3 disk, `url()` encodes the key, segment by segment, and joins it to the configured `url` (a CDN's address, for
example). Without one, it uses the `endpoint`, else `https://s3.<region>.amazonaws.com` (`us-east-1` when no region is
set), with the bucket as a subdomain, or in the path when `usePathStyleEndpoint` is on.

> [!NOTE]
> Laravel leaves the key unencoded after a configured `url`; Oriel encodes it there too.

### Temporary URLs

`temporaryUrl()` gives a signed URL that works until the date you give, on an S3 disk and on a `local` disk with
`serve: true`:

```ts
import { Storage } from '@orieljs/framework'

const url = await Storage.disk('local').temporaryUrl('invoices/1042.pdf', new Date(Date.now() + 5 * 60_000))
```

A served `local` disk has a route, `storage.<disk>`, at its `url`'s path, else at `/storage`: the link above is
`<APP_URL>/storage/invoices/1042.pdf?expires=…&signature=…`, signed over its path and query with your `APP_KEY`. The
route sends the file inline, uncached and sandboxed, so nothing in it runs. A link that's altered or has expired gets
a 403, or a 404 in production, and a path with no file gets a 404. On a served disk whose `visibility` is `public`,
every file is sent, with or without a signature. A `local` disk without `serve: true` throws.

### File metadata

`size()` gives a file's size in bytes, `lastModified()` a `Date`, and `mimeType()` its type, or `undefined`. On a
local disk, `path()` gives the file's absolute path.

## Storing files

`put()` writes a string, a `Uint8Array` or a web `ReadableStream`, creating the folders it needs:

```ts
import { Storage } from '@orieljs/framework'

await Storage.put('file.txt', 'Contents')
await Storage.put('file.txt', 'Contents', { visibility: 'public' })
```

`copy(from, to)` and `move(from, to)` copy and move a file on the same disk.

### File uploads

An uploaded file's `store()` saves it in a folder under a random name, with the extension its contents show, and gives
back the path. `storeAs()` takes the name. Both take a disk's name last:

```ts title="routes/web.ts"
import { request, Route } from '@orieljs/framework'

Route.post('/avatar', async () => {
  const file = request().file('avatar')

  const path = await file!.store('avatars')
  await file!.storeAs('avatars', 'user-1.jpg', 's3')

  return { path }
})
```

`Storage.putFile(directory, file)` and `Storage.putFileAs(directory, file, name)` do the same from the disk's side.

### File visibility

A file is `public` or `private`. On a local disk that is the file's mode: `0644` or `0600` for files, and `0755` or
`0700` for the folders `makeDirectory()` makes; a folder `put()` makes has the default mode. A disk's `visibility`
setting is its default, and `put()`'s `visibility` option sets it for one file.

> [!NOTE]
> Oriel has no `getVisibility()` or `setVisibility()`: set it when you write the file.

## Deleting files

`delete()` takes a path or an array of paths:

```ts
import { Storage } from '@orieljs/framework'

await Storage.delete('file.txt')
await Storage.delete(['file.jpg', 'file2.jpg'])
```

## Directories

`files(directory)` lists a folder's files, and `files(directory, true)` its subfolders' too; `directories()` does the
same for folders. `makeDirectory()` creates a folder and `deleteDirectory()` deletes one with everything in it.

## Live uploads

A Live component's upload is first stored as a temporary file, under `live-tmp` on your default disk, with a random
name. Your component's `store()` moves it to its place, or copies it there and deletes the temporary file when you store it
on another disk, so nothing is left behind. An upload stores once: a second `store()`, or a `temporaryUrl()` after it,
throws `UploadAlreadyStoredError`, so reset the property afterwards. When an upload finishes, temporary files older than a day are
deleted, except on an S3 disk, where listing the folder on every upload would be slow: give the bucket a lifecycle rule
for `live-tmp` instead. `live.temporary_file_upload.disk` and `directory` choose another place.

## Testing

`Storage.fake()` swaps a disk for one in memory, so a test writes no files:

```ts
import { Storage } from '@orieljs/framework'

const disk = Storage.fake('avatars')

// Upload the avatar...

await disk.assertExists('avatar.jpg')
```

[Fakes](mocking.md) covers fakes in full.

## Custom filesystems

`Storage.extend(driver, factory)` adds a driver, in a provider's `boot()` method: the factory takes a disk's settings
and returns an object with the `Filesystem` contract's methods.
