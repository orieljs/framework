import { readFile, writeFile } from 'node:fs/promises'
import {
  ConfigRepository,
  Encrypter as EncrypterToken,
  type Application,
  type CommandContext,
  type ConsoleKernel,
} from '@orieljs/contracts'
import { Encrypter } from './Encrypter'

/** The part of Console's closure-command `this` (CommandContext) that key:generate uses. */
export type KeyGenerateIO = Pick<CommandContext, 'option' | 'info' | 'line' | 'error'>

export const KEY_GENERATE_SIGNATURE =
  'key:generate {--show : Display the key instead of modifying files} {--force : Force the operation to run when in production}'

/** A fresh `base64:` key for the configured cipher. */
export function generateAppKey(cipher: string = 'aes-256-gcm'): string {
  return `base64:${Buffer.from(Encrypter.generateKey(cipher)).toString('base64')}`
}

/** Laravel's KeyGenerateCommand, as a closure-command handler (`this` is Console's CommandContext). */
export function keyGenerateHandler(app: Application): (this: KeyGenerateIO) => Promise<number> {
  return async function (this: KeyGenerateIO): Promise<number> {
    const config = app.make(ConfigRepository)
    const key = generateAppKey(String(config.get('app.cipher', 'aes-256-gcm')))
    if (this.option('show') === true) {
      this.line(key)
      return 0
    }

    const current = config.get<unknown>('app.key', '')
    if (typeof current === 'string' && current !== '' && app.isProduction() && this.option('force') !== true) {
      this.error('Application In Production! Use --force to replace the existing application key.')
      return 1
    }

    const path = app.basePath('.env')
    const contents = await readFile(path, 'utf8').catch(() => undefined)
    const pattern = /^APP_KEY=.*$/m
    if (contents === undefined || !pattern.test(contents)) {
      this.error('Unable to set application key. No APP_KEY variable was found in the .env file.')
      return 1
    }
    await writeFile(path, contents.replace(pattern, () => `APP_KEY=${key}`))
    config.set('app.key', key)
    app.forgetInstance(EncrypterToken)
    this.info('Application key set successfully.')
    return 0
  }
}

/** Registers `key:generate` on the console kernel (closure command, PC1). */
export function registerKeyGenerateCommand(kernel: ConsoleKernel, app: Application): void {
  kernel.command(KEY_GENERATE_SIGNATURE, keyGenerateHandler(app)).purpose('Set the application key')
}
