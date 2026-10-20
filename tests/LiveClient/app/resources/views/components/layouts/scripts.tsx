import type { Renderable } from '@orieljs/view'

/**
 * The browser layout with page scripts: every page loads the Live client; page two's head adds one, page three's adds
 * scripts the browser never runs or can't load, and the slow page's adds one that takes a while to arrive.
 */
export default function ScriptsLayout({ children, title }: { children?: Renderable; title?: string }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title ?? 'Live'}</title>
        <script dangerouslySetInnerHTML={{ __html: 'window.ran = window.ran || []' }} />
        {/* After a deploy, the page names a new build of the client: another copy of the module. */}
        <script type="module" dangerouslySetInnerHTML={{ __html: `import { Live } from '/live.js${title === 'Scripts deployed' ? '?v=2' : ''}'\nLive.start()` }} />
        {title === 'Scripts two' ? <script src="/browser/scripts/head.js" /> : null}
        {title === 'Scripts three' ? <script type="text/plain" src="/browser/scripts/consent.js" /> : null}
        {title === 'Scripts three' ? <script nomodule src="/browser/scripts/legacy.js" /> : null}
        {title === 'Scripts three' ? <script src="/browser/scripts/missing.js" /> : null}
        {title === 'Scripts slow' ? <script src="/browser/scripts/slow.js" /> : null}
        {title?.startsWith('Scripts tracked') ? <script src={`/browser/scripts/tracked.js?v=${title === 'Scripts tracked two' ? 2 : 1}`} data-navigate-track /> : null}
      </head>
      <body>{children}</body>
    </html>
  )
}
