import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const STATUS_TEXTS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  407: 'Proxy Authentication Required',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  411: 'Length Required',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  414: 'URI Too Long',
  415: 'Unsupported Media Type',
  416: 'Range Not Satisfiable',
  417: 'Expectation Failed',
  418: "I'm a teapot",
  419: 'Page Expired',
  421: 'Misdirected Request',
  422: 'Unprocessable Content',
  423: 'Locked',
  424: 'Failed Dependency',
  425: 'Too Early',
  426: 'Upgrade Required',
  428: 'Precondition Required',
  429: 'Too Many Requests',
  431: 'Request Header Fields Too Large',
  451: 'Unavailable For Legal Reasons',
  500: 'Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  505: 'HTTP Version Not Supported',
  506: 'Variant Also Negotiates',
  507: 'Insufficient Storage',
  508: 'Loop Detected',
  510: 'Not Extended',
  511: 'Network Authentication Required',
}

/**
 * The text an error page shows for a status: Laravel's own wording where it has a view ("Server Error", "Page
 * Expired"), else Symfony's `Response::$statusTexts`, which Laravel shows for the others.
 */
export function statusText(status: number): string {
  return STATUS_TEXTS[status] ?? (status >= 500 ? 'Server Error' : 'Error')
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

/** Laravel's minimal error page: "404 | Not Found". */
export function minimalPage(status: number, message: string): string {
  const title = escapeHtml(message)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#f7fafc;color:#1a202c;display:flex;align-items:center;justify-content:center;min-height:100vh}.code{padding:0 1rem;border-right:1px solid #a0aec0;font-size:1.125rem}.message{padding:0 1rem;font-size:1.125rem;text-transform:uppercase;letter-spacing:.05em}</style>
</head>
<body><div class="code">${status}</div><div class="message">${title}</div></body>
</html>`
}

export interface StackFrame {
  readonly file: string
  readonly line: number
  readonly column: number
  readonly text: string
}

/** Parses V8/JavaScriptCore stack lines into frames that point at files. */
export function stackFrames(error: Error): StackFrame[] {
  const frames: StackFrame[] = []
  for (const raw of (error.stack ?? '').split('\n').slice(1)) {
    const text = raw.trim()
    const match = /(?:\(|@|at )((?:file:\/\/)?(?:\/|[A-Za-z]:\\)[^()]*?):(\d+):(\d+)\)?$/.exec(text)
    if (match === null) continue
    const location = match[1]!
    const file = location.startsWith('file://') ? fileURLToPath(location) : location
    frames.push({ file, line: Number(match[2]), column: Number(match[3]), text })
  }
  return frames
}

/** Up to `radius` lines either side of the frame's line, or undefined when the file can't be read. */
async function excerpt(frame: StackFrame, radius = 5): Promise<string | undefined> {
  const source = await readFile(frame.file, 'utf8').catch(() => undefined)
  if (source === undefined) return undefined
  const lines = source.split('\n')
  const start = Math.max(1, frame.line - radius)
  const end = Math.min(lines.length, frame.line + radius)
  const rows: string[] = []
  for (let number = start; number <= end; number++) {
    const current = number === frame.line ? ' class="current"' : ''
    rows.push(`<tr${current}><td class="n">${number}</td><td><code>${escapeHtml(lines[number - 1] ?? '')}</code></td></tr>`)
  }
  return `<table class="source">${rows.join('')}</table>`
}

/** The APP_DEBUG page: class, message, request, a source excerpt of the first app frame, the stack and causes. */
export async function debugPage(error: unknown, method: string, url: string): Promise<string> {
  const err = error instanceof Error ? error : new Error(String(error))
  const frames = stackFrames(err)
  const appFrame = frames.find((frame) => !frame.file.includes('node_modules') && !frame.file.startsWith('node:')) ?? frames[0]
  const source = appFrame === undefined ? undefined : await excerpt(appFrame)
  const causes: string[] = []
  for (let cause = err.cause, depth = 0; cause !== undefined && depth < 5; cause = (cause as Error).cause, depth++) {
    causes.push(`<li>${escapeHtml(cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause))}</li>`)
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(err.message || err.name)}</title>
<style>body{margin:0;font-family:ui-sans-serif,system-ui,sans-serif;background:#f3f4f6;color:#111827}main{max-width:1100px;margin:2rem auto;padding:0 1rem}header{background:#fff;border-radius:.5rem;padding:1.5rem;box-shadow:0 1px 3px #0001}.class{color:#dc2626;font-weight:600}.message{font-size:1.5rem;margin:.5rem 0}.request{color:#6b7280}section{background:#fff;border-radius:.5rem;padding:1rem;margin-top:1rem;box-shadow:0 1px 3px #0001;overflow:auto}.source td{padding:0 .5rem;white-space:pre;font-size:.85rem}.source .n{color:#9ca3af;text-align:right}.source .current{background:#fee2e2}ol{font-family:ui-monospace,monospace;font-size:.85rem}</style>
</head>
<body><main>
<header><div class="class">${escapeHtml(err.name)}</div><div class="message">${escapeHtml(err.message)}</div><div class="request">${escapeHtml(method)} ${escapeHtml(url)}</div></header>
${appFrame === undefined ? '' : `<section><div>${escapeHtml(appFrame.file)}:${appFrame.line}</div>${source ?? ''}</section>`}
<section><ol>${frames.map((frame) => `<li>${escapeHtml(frame.text)}</li>`).join('')}</ol></section>
${causes.length === 0 ? '' : `<section><div>Caused by</div><ul>${causes.join('')}</ul></section>`}
</main></body>
</html>`
}
