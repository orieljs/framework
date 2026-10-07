import { HttpException } from './errors'

/**
 * Whether a JSON text nests objects and arrays deeper than `maxDepth`, found by scanning (no parsing, no recursion):
 * brackets inside strings don't count. The kernel answers 400 for such bodies (http.max_json_depth) before the
 * recursive input handling (sanitizing, TrimStrings, validation) could overflow the stack.
 */
export function exceedsJsonDepth(text: string, maxDepth: number): boolean {
  let depth = 0
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (inString) {
      if (code === 92) i++ // a backslash escapes the next character
      else if (code === 34) inString = false
    } else if (code === 34) inString = true
    else if (code === 123 || code === 91) {
      if (++depth > maxDepth) return true
    } else if (code === 125 || code === 93) depth--
  }
  return false
}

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
