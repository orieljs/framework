import { HttpException } from './errors'

/** Reads a request body into memory, refusing more than `limit` bytes (413), like PHP's post_max_size. */
export async function readBody(raw: Request, limit: number | null): Promise<Uint8Array> {
  if (raw.body === null) return new Uint8Array(0)
  const declared = Number(raw.headers.get('content-length') ?? NaN)
  if (limit !== null && Number.isFinite(declared) && declared > limit) {
    await raw.body.cancel()
    throw new HttpException(413, 'Content Too Large')
  }
  const reader = raw.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (limit !== null && size > limit) {
      await reader.cancel()
      throw new HttpException(413, 'Content Too Large')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}
