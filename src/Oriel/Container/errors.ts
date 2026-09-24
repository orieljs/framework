import type { OrielError } from '@orieljs/contracts'

export class BindingResolutionError extends Error implements OrielError {
  readonly kind = 'BindingResolution' as const
  override readonly name = 'BindingResolutionError'
}

export class CircularDependencyError extends Error implements OrielError {
  readonly kind = 'CircularDependency' as const
  override readonly name = 'CircularDependencyError'
  constructor(readonly chain: string[]) {
    super(`Circular dependency detected: ${chain.join(' -> ')}`)
  }
}

export class ContainerNotAvailableError extends Error implements OrielError {
  readonly kind = 'ContainerNotAvailable' as const
  override readonly name = 'ContainerNotAvailableError'
  constructor(what: string) {
    super(
      `Cannot resolve [${what}]: no container is available. inject(), helpers and facades only work while the ` +
        `application is running (inside a request, job, command, provider or app.run()). ` +
        `Don't call them at module top level.`,
    )
  }
}
