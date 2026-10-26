import { AuthServiceProvider } from '@orieljs/auth'
import { BusServiceProvider } from '@orieljs/bus'
import { CacheServiceProvider } from '@orieljs/cache'
import { ConsoleServiceProvider } from '@orieljs/console'
import type { ServiceProviderClass } from '@orieljs/contracts'
import { CookieServiceProvider } from '@orieljs/cookie'
import { DatabaseServiceProvider } from '@orieljs/database'
import { EncryptionServiceProvider } from '@orieljs/encryption'
import { EventServiceProvider } from '@orieljs/events'
import { FilesystemServiceProvider } from '@orieljs/filesystem'
import { HashingServiceProvider } from '@orieljs/hashing'
import { HttpServiceProvider } from '@orieljs/http'
import { InertiaServiceProvider } from '@orieljs/inertia'
import { LiveServiceProvider } from '@orieljs/live'
import { LogServiceProvider } from '@orieljs/log'
import { MailServiceProvider } from '@orieljs/mail'
import { NotificationsServiceProvider } from '@orieljs/notifications'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { QueueServiceProvider } from '@orieljs/queue'
import { RoutingServiceProvider } from '@orieljs/routing'
import { SessionServiceProvider } from '@orieljs/session'
import { ValidationServiceProvider } from '@orieljs/validation'
import { VercelServiceProvider } from '@orieljs/vercel'
import { ViewServiceProvider } from '@orieljs/view'
import { IdeServiceProvider } from './ide/IdeServiceProvider'

/**
 * The framework's providers, in dependency order: each one's register() and boot() may rely on the ones before it
 * (the web group needs Encryption, Cookie and Session before Auth and Routing; Queue needs Database for batches).
 * The app's own providers are registered after these.
 */
export function defaultProviders(): ServiceProviderClass[] {
  return [
    PipelineServiceProvider, EncryptionServiceProvider, CookieServiceProvider, SessionServiceProvider,
    HashingServiceProvider, LogServiceProvider, EventServiceProvider, CacheServiceProvider,
    FilesystemServiceProvider, DatabaseServiceProvider, QueueServiceProvider, BusServiceProvider,
    MailServiceProvider, NotificationsServiceProvider, ValidationServiceProvider, AuthServiceProvider,
    ViewServiceProvider, InertiaServiceProvider, LiveServiceProvider, RoutingServiceProvider, HttpServiceProvider,
    ConsoleServiceProvider, IdeServiceProvider, VercelServiceProvider,
  ]
}
