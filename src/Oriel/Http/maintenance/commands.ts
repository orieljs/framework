import { ConfigRepository, ViewFactory, type Application, type CommandContext, type ConsoleKernel, type MaintenanceModeData } from '@orieljs/contracts'
import { Str } from '@orieljs/support'

const DOWN =
  'down {--redirect= : The path that users should be redirected to} ' +
  '{--render= : The view that should be prerendered for display during maintenance mode} ' +
  '{--retry= : The number of seconds after which the request may be retried} ' +
  '{--refresh= : The number of seconds after which the browser may refresh} ' +
  '{--secret= : The secret phrase that may be used to bypass maintenance mode} ' +
  '{--with-secret : Generate a random secret phrase that may be used to bypass maintenance mode} ' +
  '{--status=503 : The status code that should be used when returning the maintenance mode response}'

/** A value option, absent when unset or empty. */
function value(command: CommandContext, name: string): string | undefined {
  const given: unknown = command.option(name)
  return given === undefined || given === null || given === false || given === '' ? undefined : String(given)
}

/** Laravel 11's `down` and `up`: maintenance mode, in the driver `app.maintenance.driver` names. */
export function registerMaintenanceCommands(kernel: ConsoleKernel, app: Application): void {
  kernel
    .command(DOWN, async function (this: CommandContext) {
      const numbers: Partial<Record<'status' | 'retry' | 'refresh', number>> = {}
      for (const name of ['status', 'retry', 'refresh'] as const) {
        const given = value(this, name)
        if (given === undefined) continue
        if (!/^\d+$/.test(given)) {
          this.error(`The --${name} option must be a number.`)
          return 1
        }
        numbers[name] = Number(given)
      }

      const mode = app.maintenanceMode()
      const secret = this.option('with-secret') === true ? Str.random(16) : value(this, 'secret')
      if ((await mode.active()) && secret === undefined) {
        this.info('Application is already down.')
        return 0
      }

      const data: MaintenanceModeData = { status: numbers.status ?? 503 }
      const redirect = value(this, 'redirect')
      if (redirect !== undefined) data.redirect = redirect === '/' ? '/' : `/${redirect.replace(/^\/+|\/+$/g, '')}`
      if (numbers.retry !== undefined && numbers.retry > 0) data.retry = numbers.retry
      if (numbers.refresh !== undefined && numbers.refresh > 0) data.refresh = numbers.refresh
      if (secret !== undefined) data.secret = secret
      const render = value(this, 'render')
      if (render !== undefined) {
        if (!app.bound(ViewFactory)) {
          this.error('--render needs the View service provider.')
          return 1
        }
        data.template = await app.make(ViewFactory).make(render, { retryAfter: data.retry }).render()
      }

      await mode.activate(data)
      this.info('Application is now in maintenance mode.')
      if (secret !== undefined) {
        const url = (app.bound(ConfigRepository) ? app.make(ConfigRepository).get<string>('app.url', 'http://localhost') : 'http://localhost') ?? 'http://localhost'
        this.info(`You may bypass maintenance mode via [${url.replace(/\/+$/, '')}/${secret}].`)
      }
      return 0
    })
    .purpose('Put the application into maintenance / demo mode')

  kernel
    .command('up', async function (this: CommandContext) {
      const mode = app.maintenanceMode()
      if (!(await mode.active())) {
        this.info('Application is already up.')
        return 0
      }
      await mode.deactivate()
      this.info('Application is now live.')
      return 0
    })
    .purpose('Bring the application out of maintenance mode')
}
