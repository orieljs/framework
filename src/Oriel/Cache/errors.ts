import type { OrielError } from '@orieljs/contracts'

export class LockTimeoutError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'LockTimeoutError'
  constructor(readonly lockName: string) {
    super(`Unable to acquire lock [${lockName}].`)
  }
}

export class TagsNotSupportedError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'TagsNotSupportedError'
  constructor(store: string) {
    super(`The [${store}] cache store does not support tags. Only the redis store does.`)
  }
}

export class UnknownCacheStoreError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownCacheStoreError'
  constructor(name: string) {
    super(`Cache store [${name}] is not configured. Add it to config('cache.stores').`)
  }
}

export class UnknownCacheDriverError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownCacheDriverError'
  constructor(driver: string) {
    super(`Cache driver [${driver}] is not supported. Register it first with CacheManager.extend().`)
  }
}

export class InvalidCacheConfigError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'InvalidCacheConfigError'
}
