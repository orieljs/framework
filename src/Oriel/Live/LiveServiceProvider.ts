import { ConfigRepository, ConsoleKernel, HttpRequest, LiveManager, PaginationState, Router } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpResponse, ServiceProvider } from '@orieljs/support'
import { registerLiveCommands } from './commands'
import { isComponentClass } from './Component'
import { LiveComponentManager } from './LiveComponentManager'
import { discover } from './naming'
import { PERSISTENT_MIDDLEWARE } from './persistent'
import { handlePreview, handleUpload, PREVIEW_URI, UPLOAD_URI, uploadMiddleware } from './uploads'
import { livePaginationState } from './WithPagination'

/** The URI the client runtime posts updates to. */
export const UPDATE_URI = '/oriel/live/update'

/**
 * Where the client gets a session before its first update when the page came without one (a page cached at a CDN):
 * through the `web` middleware, so the answer sets the session and XSRF-TOKEN cookies (Sanctum's csrf-cookie route).
 */
export const SESSION_URI = '/oriel/live/session'

/**
 * Binds the LiveManager and the PaginationState that WithPagination components answer, merges the `live` config,
 * registers POST /oriel/live/update (named `live.update`, in the `web` group: sessions and CSRF apply), the upload and
 * preview routes of WithFileUploads (`live.upload-file`, `live.preview-file`), the make:live command, and the
 * components under app/Live.
 */
export class LiveServiceProvider extends ServiceProvider {
  override register(): void {
    // persistent_middleware: the page route's middleware (aliases) every update re-applies, with the route's parameters
    // bound again for can: (Livewire's persistent middleware).
    this.mergeConfigFrom({ class_path: this.app.appPath('Live'), layout: 'components.layouts.app', persistent_middleware: [...PERSISTENT_MIDDLEWARE] }, 'live')
    this.app.singleton(LiveComponentManager, () => new LiveComponentManager(this.app))
    this.app.singleton(LiveManager, (container) => container.make(LiveComponentManager))
    // paginate() in a WithPagination component's mount(), update or render() shows its page (Database asks this first).
    this.app.singleton(PaginationState, () => livePaginationState)
  }

  override async boot(): Promise<void> {
    const manager = this.app.make(LiveComponentManager)
    if (this.app.bound(Router)) {
      const router = this.app.make(Router)
      router
        .post(UPDATE_URI, () => manager.handle(inject(HttpRequest)))
        .middleware('web')
        .name('live.update')
      router
        .get(SESSION_URI, () => new HttpResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } }))
        .middleware('web')
        .name('live.session')
      // WithFileUploads: the signed upload URL _startUpload() hands out, and the temporaryUrl() previews.
      router
        .post(UPLOAD_URI, () => handleUpload(inject(HttpRequest)))
        .middleware(uploadMiddleware())
        .name('live.upload-file')
      router
        .get(`${PREVIEW_URI}/{filename}`, (filename: string) => handlePreview(inject(HttpRequest), filename))
        .middleware('web')
        .name('live.preview-file')
    }
    if (this.app.bound(ConsoleKernel)) registerLiveCommands(this.app.make(ConsoleKernel), this.app)
    const directory = this.app.make(ConfigRepository).get<string>('live.class_path', this.app.appPath('Live'))
    for (const [name, exported] of await this.app.run(() => discover(directory))) {
      if (isComponentClass(exported)) manager.register(exported, name)
    }
  }
}
