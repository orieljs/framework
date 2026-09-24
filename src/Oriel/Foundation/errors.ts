export class ProviderBootError extends Error {
  override readonly name = 'ProviderBootError'
  constructor(readonly provider: string, cause: unknown) {
    super(`Service provider [${provider}] failed to boot: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}

export class ProviderRegisterError extends Error {
  override readonly name = 'ProviderRegisterError'
  constructor(readonly provider: string, cause: unknown) {
    super(`Service provider [${provider}] failed to register: ${cause instanceof Error ? cause.message : String(cause)}`, { cause })
  }
}
