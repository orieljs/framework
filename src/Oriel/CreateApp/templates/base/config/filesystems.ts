import { dirname, join } from 'node:path'
import { env } from '@orieljs/framework'

const basePath = dirname(import.meta.dirname)

export default {
  default: env('FILESYSTEM_DISK', 'local'),
  disks: {
    // Disk roots are absolute: the local driver uses them as given.
    local: { driver: 'local', root: join(basePath, 'storage/app/private'), serve: true },
    public: {
      driver: 'local',
      root: join(basePath, 'storage/app/public'),
      url: String(env('APP_URL', 'http://localhost')) + '/storage',
      visibility: 'public',
    },
    s3: {
      driver: 's3',
      key: env('AWS_ACCESS_KEY_ID'),
      secret: env('AWS_SECRET_ACCESS_KEY'),
      region: env('AWS_DEFAULT_REGION'),
      bucket: env('AWS_BUCKET'),
      url: env('AWS_URL'),
      endpoint: env('AWS_ENDPOINT'),
      usePathStyleEndpoint: env('AWS_USE_PATH_STYLE_ENDPOINT', false),
    },
    // A Vercel Blob store: files that outlive a Vercel function. Vercel sets the token when a store is connected.
    blob: {
      driver: 'vercel-blob',
      token: env('BLOB_READ_WRITE_TOKEN'),
      url: env('BLOB_URL'),
      root: env('BLOB_ROOT', ''),
    },
  },
  links: { [join(basePath, 'public/storage')]: join(basePath, 'storage/app/public') },
}
