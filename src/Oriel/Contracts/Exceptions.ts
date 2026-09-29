export type ErrorKind =
  | 'Http' // generic HttpException(status)
  | 'Server' // internal framework failure → 500, logged; message hidden unless app.debug
  | 'ModelNotFound' // → 404
  | 'Validation' // → 422 JSON, or redirect back with errors + old input
  | 'Authentication' // → 401 JSON, or redirect to login
  | 'Authorization' // → 403
  | 'TokenMismatch' // → 419
  | 'BindingResolution' // container: nothing bound
  | 'CircularDependency' // container: A -> B -> A
  | 'ContainerNotAvailable' // inject()/facade used with no current container

/** Every error thrown by the framework implements this. The exception handler switches on `kind`. */
export interface OrielError extends Error {
  readonly kind: ErrorKind
  /** HTTP status the error should render as, when relevant. */
  readonly status?: number
  readonly headers?: Record<string, string>
}

export interface ValidationError extends OrielError {
  readonly kind: 'Validation'
  readonly errors: Record<string, string[]>
  readonly errorBag: string
  /** Where to redirect for non-JSON requests (defaults to back()). */
  readonly redirectTo?: string
}

export interface AuthenticationError extends OrielError {
  readonly kind: 'Authentication'
  readonly guards: string[]
  readonly redirectTo?: string
}

export interface ModelNotFoundError extends OrielError {
  readonly kind: 'ModelNotFound'
  readonly model: string
  readonly ids: unknown[]
}
