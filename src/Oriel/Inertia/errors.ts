import type { OrielError } from '@orieljs/contracts'

/** A page component that doesn't exist on disk (inertia.pages.ensure_pages_exist). */
export class ComponentNotFoundError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500

  constructor(readonly component: string) {
    super(`Inertia page component [${component}] not found.`)
    this.name = 'ComponentNotFoundError'
  }
}

/** An Inertia response outside a request, or a misconfiguration. */
export class InertiaError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500

  constructor(message: string) {
    super(message)
    this.name = 'InertiaError'
  }
}

/** An SSR render that failed while inertia.ssr.throw_on_error is on. */
export class SsrError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'SsrError'
  }
}
