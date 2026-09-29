/**
 * The socket address of each incoming Request, filled by the server adapters (and by test clients).
 * Kept on globalThis under a Symbol.for key, so a package that can't import @orieljs/http (Testing) can set it.
 */
const KEY = Symbol.for('oriel:http.client-address')
const store = ((globalThis as unknown as Record<symbol, WeakMap<Request, string> | undefined>)[KEY] ??= new WeakMap<Request, string>())

export function setClientAddress(request: Request, address: string | undefined): void {
  if (address !== undefined && address !== '') store.set(request, address)
}

export function clientAddress(request: Request): string | undefined {
  return store.get(request)
}
