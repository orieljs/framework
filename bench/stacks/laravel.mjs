// Laravel: `composer create-project laravel/laravel` with bench/apps/laravel copied over, behind nginx and PHP-FPM as
// Laravel's deployment docs show: OPcache on without timestamp checks, `php artisan optimize`, production.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run, startServer, stopPorts } from '../process.mjs'

const PORT = 8702
const FPM = 9101
const dir = (ctx) => join(ctx.work, 'laravel')
const env = (ctx) => ({
  APP_ENV: 'production',
  APP_DEBUG: 'false',
  LOG_LEVEL: 'error',
  // PGGSSENCMODE: on macOS, libpq's GSSAPI attempt loads Apple frameworks that abort in a forked PHP-FPM worker
  // ("may have been in progress in another thread when fork() was called"); Linux servers don't need it.
  ...(ctx.db === 'pg' ? { DB_CONNECTION: 'pgsql', DB_URL: ctx.pgUrl, PGGSSENCMODE: 'disable' } : { DB_CONNECTION: 'sqlite' }),
  // --session=cookie: the session in an encrypted cookie, as FastAPI and Next.js keep theirs.
  ...(ctx.session === 'cookie' ? { SESSION_DRIVER: 'cookie' } : {}),
})
const prefix = (formula) => execFileSync('brew', ['--prefix', formula], { encoding: 'utf8' }).trim()
const artisan = (ctx, ...args) => run('php', ['artisan', ...args], { cwd: dir(ctx), env: env(ctx) })

/** bench/apps/laravel/<name> with its {{…}} filled in, written to `target`. */
function writeConfig(ctx, name, target) {
  const values = { DIR: dir(ctx), PORT: String(PORT), FPM: String(FPM), NGINX_CONF: join(execFileSync('brew', ['--prefix'], { encoding: 'utf8' }).trim(), 'etc/nginx') }
  const text = readFileSync(join(ctx.root, 'bench/apps/laravel', name), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, key) => values[key])
  writeFileSync(target, text)
}

export default {
  name: 'laravel',
  ports: [PORT, FPM],
  processes: 'all',
  databases: ['pg', 'sqlite'],
  sqliteFile: (ctx) => join(dir(ctx), 'database/database.sqlite'),
  async setup(ctx) {
    rmSync(dir(ctx), { recursive: true, force: true })
    run('composer', ['create-project', 'laravel/laravel', dir(ctx), '--no-interaction', '--prefer-dist'])
    cpSync(join(ctx.root, 'bench/apps/laravel'), dir(ctx), { recursive: true, filter: (source) => !source.endsWith('.conf') })
  },
  async start(ctx) {
    // The config cached for the last database first (it would win over the environment), then the migrations, then
    // optimize:clear, which also empties the cache table the migrations create.
    artisan(ctx, 'config:clear')
    artisan(ctx, 'migrate', '--force')
    artisan(ctx, 'optimize:clear')
    artisan(ctx, 'optimize')
    const about = JSON.parse(execFileSync('php', ['artisan', 'about', '--only=environment', '--json'], { cwd: dir(ctx), env: { ...process.env, ...env(ctx) }, encoding: 'utf8' }))
    if (about.environment?.environment !== 'production' || about.environment?.debug_mode !== false) {
      throw new Error(`Laravel isn't in production: ${JSON.stringify(about.environment)}`)
    }
    for (const sub of ['.nginx', '.fpm']) mkdirSync(join(dir(ctx), sub), { recursive: true })
    writeConfig(ctx, 'php-fpm.conf', join(dir(ctx), '.fpm/php-fpm.conf'))
    writeConfig(ctx, 'nginx.conf', join(dir(ctx), '.nginx/nginx.conf'))
    const opcache = ['opcache.enable=1', 'opcache.validate_timestamps=0', 'opcache.memory_consumption=256', 'opcache.max_accelerated_files=20000']
    startServer(join(prefix('php'), 'sbin/php-fpm'), ['-F', '-y', join(dir(ctx), '.fpm/php-fpm.conf'), ...opcache.flatMap((flag) => ['-d', flag])], {
      cwd: dir(ctx),
      env: env(ctx),
      log: join(dir(ctx), '.fpm/server.log'),
    })
    startServer('nginx', ['-p', join(dir(ctx), '.nginx'), '-c', join(dir(ctx), '.nginx/nginx.conf'), '-g', 'daemon off;'], {
      cwd: dir(ctx),
      env: env(ctx),
      log: join(dir(ctx), '.nginx/server.log'),
    })
  },
  async stop() {
    await stopPorts([PORT, FPM])
  },
}
