/** A small extension ↔ MIME map for uploads and downloads (not exhaustive on purpose). */
const TYPES: Record<string, string> = {
  avif: 'image/avif',
  css: 'text/css',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  gz: 'application/gzip',
  html: 'text/html',
  ico: 'image/vnd.microsoft.icon',
  jpg: 'image/jpeg',
  js: 'text/javascript',
  map: 'application/json',
  json: 'application/json',
  md: 'text/markdown',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  otf: 'font/otf',
  pdf: 'application/pdf',
  png: 'image/png',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  txt: 'text/plain',
  wasm: 'application/wasm',
  webm: 'video/webm',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml: 'application/xml',
  zip: 'application/zip',
}
const ALIASES: Record<string, string> = { jpeg: 'jpg', htm: 'html', mjs: 'js', text: 'txt' }
const EXTENSIONS = Object.fromEntries(Object.entries(TYPES).map(([extension, type]) => [type, extension]))

/** 'report.PDF' or 'pdf' → 'application/pdf'; unknown → 'application/octet-stream'. */
export function mimeFromExtension(pathOrExtension: string): string {
  const extension = pathOrExtension.slice(pathOrExtension.lastIndexOf('.') + 1).toLowerCase()
  return TYPES[ALIASES[extension] ?? extension] ?? 'application/octet-stream'
}

/** 'image/jpeg; charset=…' → 'jpg'; unknown → undefined. */
export function extensionFromMime(type: string): string | undefined {
  return EXTENSIONS[type.split(';')[0]!.trim().toLowerCase()]
}
