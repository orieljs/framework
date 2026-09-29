import { AuthorizationError } from '../errors'

/** Laravel's Illuminate\Auth\Access\Response: what an ability or policy method may return instead of a boolean. */
export class GateResponse {
  readonly #allowed: boolean
  readonly #message: string | undefined
  readonly #code: string | undefined
  readonly #status: number | undefined

  constructor(allowed: boolean, message?: string, code?: string, status?: number) {
    this.#allowed = allowed
    this.#message = message
    this.#code = code
    this.#status = status
  }

  static allow(message?: string, code?: string): GateResponse {
    return new GateResponse(true, message, code)
  }

  static deny(message?: string, code?: string): GateResponse {
    return new GateResponse(false, message, code)
  }

  static denyWithStatus(status: number, message?: string, code?: string): GateResponse {
    return new GateResponse(false, message, code, status)
  }

  static denyAsNotFound(message?: string, code?: string): GateResponse {
    return GateResponse.denyWithStatus(404, message, code)
  }

  allowed(): boolean {
    return this.#allowed
  }

  denied(): boolean {
    return !this.#allowed
  }

  message(): string | undefined {
    return this.#message
  }

  code(): string | undefined {
    return this.#code
  }

  status(): number | undefined {
    return this.#status
  }

  /** Throws an AuthorizationError (403, or the chosen status) when denied. */
  authorize(): this {
    if (this.denied()) throw new AuthorizationError(this.#message, this.#status ?? 403, this.#code)
    return this
  }
}
