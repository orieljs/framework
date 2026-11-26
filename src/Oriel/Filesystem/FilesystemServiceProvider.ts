import { ConsoleKernel, FilesystemManager as FilesystemManagerToken, Router } from '@orieljs/contracts'
import { ServiceProvider } from '@orieljs/support'
import { FilesystemManager } from './FilesystemManager'
import { serveFiles } from './ServeFile'
import { registerStorageLinkCommand } from './StorageLinkCommand'

/**
 * Binds the FilesystemManager, merges Laravel 11's `filesystems` defaults, registers `storage:link`, and adds the
 * route of each local disk with `serve: true`.
 */
export class FilesystemServiceProvider extends ServiceProvider {
  override register(): void {
    this.mergeConfigFrom(
      {
        default: process.env.FILESYSTEM_DISK ?? 'local',
        disks: {
          local: {
            driver: 'local',
            root: this.app.storagePath('app/private'),
          },
          public: {
            driver: 'local',
            root: this.app.storagePath('app/public'),
            url: `${process.env.APP_URL ?? ''}/storage`,
            visibility: 'public',
          },
          s3: {
            driver: 's3',
            key: process.env.AWS_ACCESS_KEY_ID,
            secret: process.env.AWS_SECRET_ACCESS_KEY,
            region: process.env.AWS_DEFAULT_REGION,
            bucket: process.env.AWS_BUCKET,
            url: process.env.AWS_URL,
            endpoint: process.env.AWS_ENDPOINT,
            usePathStyleEndpoint: process.env.AWS_USE_PATH_STYLE_ENDPOINT === 'true',
          },
        },
      },
      'filesystems',
    )
    this.app.singleton(FilesystemManagerToken, (container) => new FilesystemManager(container))
  }

  override boot(): void {
    if (this.app.bound(ConsoleKernel)) registerStorageLinkCommand(this.app.make(ConsoleKernel), this.app)
    if (this.app.bound(Router)) serveFiles(this.app, this.app.make(Router))
  }
}
