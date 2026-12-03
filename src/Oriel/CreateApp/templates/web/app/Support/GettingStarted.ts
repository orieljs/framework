import { existsSync, readdirSync } from 'node:fs'
import { app, config, DiagnosingHealth, Route } from '@orieljs/framework'
import { EventDispatcher, RoutingPaths } from '@orieljs/framework/contracts'
import type { User } from '../Models/User'

/** One step of the dashboard's Getting started checklist. */
export interface GettingStartedStep {
  key: 'account' | 'email' | 'page' | 'data' | 'tests'
  title: string
  description: string | null
  /** The command the dashboard offers to copy, if the step has one. */
  command: string | null
  /** Ticked from the app's own state. "Run the tests" never is: the browser keeps its manual tick. */
  done: boolean
}

/** The dashboard's "Your app" card. */
export interface AppDetails {
  environment: string
  oriel: string
  runtime: string
  database: string
  queue: string
  mail: string
  /** The health route and whether its checks pass now (DiagnosingHealth, as the route runs them); null without one. */
  health: { path: string; healthy: boolean } | null
}

export interface GettingStartedData {
  steps: GettingStartedStep[]
  app: AppDetails
}

/** The named routes the starter kits and the framework register: any other named route is one of the app's own. */
export const KIT_ROUTES: readonly string[] = [
  'home',
  'dashboard',
  'register',
  'login',
  'logout',
  'password.request',
  'password.email',
  'password.reset',
  'password.store',
  'verification.notice',
  'verification.verify',
  'verification.send',
  'profile.edit',
  'profile.update',
  'profile.destroy',
  'password.edit',
  'password.update',
  'appearance.edit',
  'password.confirm',
  'password.confirm.store',
  'two-factor.login',
  'two-factor.login.store',
  'two-factor.show',
  'two-factor.enable',
  'two-factor.disable',
  'two-factor.confirm',
  'two-factor.regenerate-recovery-codes',
  'two-factor.qr-code',
  'two-factor.secret-key',
  'two-factor.recovery-codes',
  'live.update',
  'live.session',
  'live.upload-file',
  'live.preview-file',
  'vercel.schedule',
  'storage.local',
]

const DATABASES: Readonly<Record<string, string>> = { sqlite: 'SQLite', pgsql: 'PostgreSQL', mysql: 'MySQL', mariadb: 'MariaDB' }

/**
 * The dashboard's Getting started checklist, ticked from the app's real state, and the app's details. Both are for
 * the local environment only: elsewhere the dashboard gets neither (for() returns null).
 */
export class GettingStarted {
  static async for(user: User): Promise<GettingStartedData | null> {
    if (!app().environment('local')) return null
    return { steps: GettingStarted.steps(user), app: await GettingStarted.details() }
  }

  static steps(user: User): GettingStartedStep[] {
    return [
      { key: 'account', title: 'Create your account', description: null, command: null, done: true },
      { key: 'email', title: 'Verify your email', description: null, command: null, done: user.hasVerifiedEmail() },
      {
        key: 'page',
        title: 'Add your first page',
        description: 'A named route of your own in routes/web.ts.',
        command: null,
        done: GettingStarted.hasOwnRoute(),
      },
      {
        key: 'data',
        title: 'Store some data',
        description: 'A model with its migration, then migrate.',
        command: 'node oriel make:model Post -m',
        done: GettingStarted.hasOwnModel(),
      },
      {
        key: 'tests',
        title: 'Run the tests',
        description: 'Feature tests come with the kit.',
        command: 'node oriel test',
        done: false,
      },
    ]
  }

  /** A model in app/Models (or the given folder) besides User. */
  static hasOwnModel(folder = app().basePath('app/Models')): boolean {
    if (!existsSync(folder)) return false
    return readdirSync(folder).some((file) => /\.[cm]?[jt]s$/.test(file) && !file.endsWith('.d.ts') && !/^User\.[cm]?[jt]s$/.test(file))
  }

  /** A named route that isn't one of the kit's or the framework's, among the app's routes (or the given names). */
  static hasOwnRoute(
    names: readonly (string | undefined)[] = Route.getRoutes().map((route) => route.getName()),
  ): boolean {
    return names.some((name) => name !== undefined && !KIT_ROUTES.includes(name))
  }

  static async details(): Promise<AppDetails> {
    const connection = String(config('database.default'))
    const driver = String(config(`database.connections.${connection}.driver`, connection))
    const path = app(RoutingPaths).health
    return {
      environment: app().environment(),
      oriel: app().version,
      runtime: process.versions.bun === undefined ? `Node ${process.versions.node}` : `Bun ${process.versions.bun}`,
      database: DATABASES[driver] ?? driver,
      queue: String(config('queue.default')),
      mail: String(config('mail.default')),
      health: path === undefined ? null : { path, healthy: await GettingStarted.healthy() },
    }
  }

  /** Runs the health route's checks (the DiagnosingHealth listeners): false when one throws. */
  static async healthy(): Promise<boolean> {
    try {
      await app(EventDispatcher).dispatch(new DiagnosingHealth())
      return true
    } catch {
      return false
    }
  }
}
