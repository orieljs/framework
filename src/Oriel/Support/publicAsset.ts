/**
 * Source files and dotfiles in public/ are never published (public/index.ts is the entry point, not an asset), except
 * at its top `.well-known/` (app links, security.txt, domain verification) and `.nojekyll` (GitHub Pages hides files
 * starting with `_` without it). Names ending in a dot or a space are refused too, since Windows strips those when it
 * opens the file. Every segment is tested, so no folder can hide a name.
 */
const HIDDEN_SEGMENT = /^\.|\.(ts|tsx|mts|cts)$|[. ]$/i
const PUBLISHED_DOTFILES = new Set(['.well-known', '.nojekyll'])

/** Whether a path relative to public/ may be served or copied into a build: `serve()`, `vercel:build` and the export share it. */
export function isPublicAsset(relativePath: string): boolean {
  const segments = relativePath.split(/[\\/]/).filter((segment) => segment !== '')
  return !segments.some((segment, index) => HIDDEN_SEGMENT.test(segment) && !(index === 0 && PUBLISHED_DOTFILES.has(segment)))
}
